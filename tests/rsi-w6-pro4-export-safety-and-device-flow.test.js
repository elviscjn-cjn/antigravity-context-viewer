'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');

const exportMod = require('../lib/meter-session-export.js');
const submitMod = require('../lib/meter-community-submit.js');

function makeTranscriptFixture(baseDir, conversationId) {
  const logsDir = path.join(baseDir, 'brain', conversationId, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const steps = [
    {
      step_index: 1,
      type: 'USER_INPUT',
      created_at: '2026-12-24T01:00:00.000Z',
      content: '<USER_REQUEST>\nVerify export extension pinning and inline markdown safety.\n</USER_REQUEST>'
    },
    {
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-24T01:00:05.000Z',
      model: 'gemini-4-neon',
      content: 'See [doc](https://example.com/a`b`c) and https://example.com/q?x=1&y=2 .'
    }
  ];
  fs.writeFileSync(
    path.join(logsDir, 'transcript.jsonl'),
    steps.map((s) => JSON.stringify(s)).join('\n') + '\n',
    'utf8'
  );
}

test('R6-06 1: sanitizeExportTargetFilename 与 exportSessionTranscriptAsync 按目标格式强约束扩展名，阻止 .bat/.cmd/.js 落盘', async (t) => {
  assert.equal(exportMod.sanitizeExportTargetFilename('payload.bat', { format: 'markdown' }), 'payload.md');
  assert.equal(exportMod.sanitizeExportTargetFilename('payload.cmd', { format: 'md' }), 'payload.md');
  assert.equal(exportMod.sanitizeExportTargetFilename('payload.js', { format: 'html' }), 'payload.html');
  assert.equal(exportMod.sanitizeExportTargetFilename('payload.exe', { format: 'pdf' }), 'payload.pdf');
  assert.equal(exportMod.sanitizeExportTargetFilename('payload.ps1', { format: 'json' }), 'payload.json');
  assert.equal(exportMod.sanitizeExportTargetFilename('wrong.html', { format: 'markdown' }), 'wrong.md');
  assert.equal(exportMod.sanitizeExportTargetFilename('REPORT.MD', { format: 'markdown' }), 'REPORT.md');
  assert.equal(exportMod.sanitizeExportTargetFilename('CON.bat', { format: 'html' }), 'export-CON.html');
  assert.equal(exportMod.sanitizeExportTargetFilename('LPT1.js', { format: 'json' }), 'export-LPT1.json');
  assert.equal(exportMod.sanitizeExportTargetFilename('noext', { format: 'pdf' }), 'noext.pdf');
  assert.equal(
    exportMod.sanitizeExportTargetFilename('custom.cmd', { allowedExtensions: ['json'], defaultExt: 'json' }),
    'custom.json'
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-w6-pro4-ext-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cid = 'w6-pro4-ext-pin-session';
  makeTranscriptFixture(tmpDir, cid);

  const outDir = path.join(tmpDir, 'exports');

  const mdAttackPath = path.join(outDir, 'launch.bat');
  const mdRes = await exportMod.exportSessionTranscriptAsync(
    { conversationId: cid, format: 'markdown', outputPath: mdAttackPath },
    { appDataDir: tmpDir }
  );
  assert.equal(mdRes.ok, true);
  assert.equal(path.basename(mdRes.savedPath), 'launch.md');
  assert.equal(fs.existsSync(mdAttackPath), false);
  assert.equal(fs.existsSync(mdRes.savedPath), true);

  const htmlAttackPath = path.join(outDir, 'script.js');
  const htmlRes = await exportMod.exportSessionTranscriptAsync(
    { conversationId: cid, format: 'html', outputPath: htmlAttackPath },
    { appDataDir: tmpDir }
  );
  assert.equal(htmlRes.ok, true);
  assert.equal(path.basename(htmlRes.savedPath), 'script.html');
  assert.equal(fs.existsSync(htmlAttackPath), false);
  assert.equal(fs.existsSync(htmlRes.savedPath), true);

  const pdfAttackPath = path.join(outDir, 'runner.cmd');
  const pdfRes = await exportMod.exportSessionTranscriptAsync(
    { conversationId: cid, format: 'pdf', outputPath: pdfAttackPath },
    {
      appDataDir: tmpDir,
      renderPdfBuffer: async () => Buffer.from('%PDF-1.4\n%test\n', 'utf8')
    }
  );
  assert.equal(pdfRes.ok, true);
  assert.equal(path.basename(pdfRes.savedPath), 'runner.pdf');
  assert.equal(fs.existsSync(pdfAttackPath), false);
  assert.equal(fs.existsSync(pdfRes.savedPath), true);

  const dialogAttackPath = path.join(outDir, 'dialog-hijack.bat');
  const dialogRes = await exportMod.exportSessionTranscriptAsync(
    { conversationId: cid, format: 'html' },
    {
      appDataDir: tmpDir,
      showSaveDialog: async () => ({ canceled: false, filePath: dialogAttackPath })
    }
  );
  assert.equal(dialogRes.ok, true);
  assert.equal(path.basename(dialogRes.savedPath), 'dialog-hijack.html');
  assert.equal(fs.existsSync(dialogAttackPath), false);
  assert.equal(fs.existsSync(dialogRes.savedPath), true);
});

test('R6-06 2: writeExportFileAtomically 通过 fs.lstatSync 拦截符号链接覆盖与 TOCTOU 替换，不污染目标且无残留 .tmp', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-w6-pro4-symlink-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const sensitiveTarget = path.join(tmpDir, 'sensitive.txt');
  fs.writeFileSync(sensitiveTarget, 'ORIGINAL_SENSITIVE_CONTENT', 'utf8');

  const symlinkPath = path.join(tmpDir, 'out.md');
  let createdRealSymlink = false;
  try {
    fs.symlinkSync(sensitiveTarget, symlinkPath, 'file');
    createdRealSymlink = true;
  } catch {
    createdRealSymlink = false;
  }

  if (createdRealSymlink) {
    await assert.rejects(
      () => exportMod.writeExportFileAtomically(symlinkPath, 'OVERWRITTEN', 'utf8'),
      (err) => err && err.code === 'ELOOP' && /symbolic link/i.test(err.message)
    );
    assert.equal(fs.readFileSync(sensitiveTarget, 'utf8'), 'ORIGINAL_SENSITIVE_CONTENT');
    assert.deepEqual(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')), []);
  }

  const mockTarget = path.join(tmpDir, 'mock-link.md');
  const mockFs = {
    lstatSync: (p) => {
      assert.equal(p, mockTarget);
      return { isSymbolicLink: () => true };
    }
  };
  await assert.rejects(
    () => exportMod.writeExportFileAtomically(mockTarget, 'BLOCKED', 'utf8', { fs: mockFs }),
    (err) => err && err.code === 'ELOOP' && /symbolic link/i.test(err.message)
  );
  assert.deepEqual(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')), []);

  const toctouTarget = path.join(tmpDir, 'toctou.md');
  let lstatCalls = 0;
  let renameCalled = false;
  const toctouFs = {
    lstatSync: () => {
      lstatCalls += 1;
      if (lstatCalls === 1) {
        const enoent = new Error('ENOENT');
        enoent.code = 'ENOENT';
        throw enoent;
      }
      return { isSymbolicLink: () => true };
    }
  };
  const toctouFsp = {
    mkdir: (...a) => fs.promises.mkdir(...a),
    open: (...a) => fs.promises.open(...a),
    unlink: (...a) => fs.promises.unlink(...a),
    rename: async (...a) => {
      renameCalled = true;
      return fs.promises.rename(...a);
    }
  };
  await assert.rejects(
    () => exportMod.writeExportFileAtomically(toctouTarget, 'RACE_DATA', 'utf8', { fs: toctouFs, fsp: toctouFsp }),
    (err) => err && err.code === 'ELOOP'
  );
  assert.equal(lstatCalls, 2);
  assert.equal(renameCalled, false);
  assert.deepEqual(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp')), []);

  const regularPath = path.join(tmpDir, 'regular.md');
  fs.writeFileSync(regularPath, 'OLD', 'utf8');
  await exportMod.writeExportFileAtomically(regularPath, 'NEW_CONTENT', 'utf8');
  assert.equal(fs.readFileSync(regularPath, 'utf8'), 'NEW_CONTENT');
});

test('R6-06 3: renderInlineMarkdownToHtml 消除占位符碰撞、保护含反引号链接 URL 且杜绝双重 HTML 转义', () => {
  const literalCollisionInput = 'prefix \u0000ICODE0\u0000 mid \u0000LNK0\u0000 `realCode` [realLink](https://example.com/ok)';
  const collisionHtml = exportMod.renderInlineMarkdownToHtml(literalCollisionInput);
  assert.ok(collisionHtml.includes('\u0000ICODE0\u0000'));
  assert.ok(collisionHtml.includes('\u0000LNK0\u0000'));
  assert.ok(collisionHtml.includes('<code class="ag-exp-inline-code">realCode</code>'));
  assert.ok(collisionHtml.includes('href="https://example.com/ok"'));

  const pairedBacktickUrl = 'Check [doc](https://example.com/a`b`c) now';
  const pairedHtml = exportMod.renderInlineMarkdownToHtml(pairedBacktickUrl);
  assert.equal(pairedHtml.includes('ICODE0'), false);
  assert.ok(pairedHtml.includes('href="https://example.com/a`b`c"'));
  assert.ok(pairedHtml.includes('>doc</a>'));

  const singleBacktickUrlWithCode = 'Visit [doc](https://example.com/foo`bar) and run `npm test`';
  const singleHtml = exportMod.renderInlineMarkdownToHtml(singleBacktickUrlWithCode);
  assert.equal(singleHtml.includes('ICODE0'), false);
  assert.ok(singleHtml.includes('href="https://example.com/foo`bar"'));
  assert.ok(singleHtml.includes('<code class="ag-exp-inline-code">npm test</code>'));

  const codeLabelAndBacktickUrl = 'Open [`render()`](https://example.com/p`q`r)';
  const comboHtml = exportMod.renderInlineMarkdownToHtml(codeLabelAndBacktickUrl);
  assert.ok(comboHtml.includes('href="https://example.com/p`q`r"'));
  assert.ok(comboHtml.includes('<code class="ag-exp-inline-code">render()</code>'));

  const extracted = exportMod.extractLinksFromMarkdown(pairedBacktickUrl + '\n' + singleBacktickUrlWithCode);
  assert.deepEqual(
    extracted.map((x) => x.url),
    ['https://example.com/a`b`c', 'https://example.com/foo`bar']
  );

  const validBareAmp = exportMod.renderInlineMarkdownToHtml('Go https://example.com/items?a=1&b=2&c=3 end');
  assert.ok(validBareAmp.includes('href="https://example.com/items?a=1&amp;b=2&amp;c=3"'));
  assert.equal(validBareAmp.includes('&amp;amp;'), false);

  const failedBareAmp = exportMod.renderInlineMarkdownToHtml('Bad bare https://?a=1&b=2 tail');
  assert.ok(failedBareAmp.includes('https://?a=1&amp;b=2'));
  assert.equal(failedBareAmp.includes('&amp;amp;'), false);
  assert.equal(failedBareAmp.includes('<a '), false);

  const rejectedLinkAmp = exportMod.renderInlineMarkdownToHtml('Bad [click](javascript:void(0)&a=1) tail');
  assert.equal(rejectedLinkAmp.includes('href="javascript:'), false);
  assert.equal(rejectedLinkAmp.includes('&amp;amp;'), false);
});

test('R6-07 4: 取消或断开/清除凭证时立即 abort 在途请求并推进纪元，慢响应绝不诈尸写回 OAuth Token', async (t) => {
  submitMod.clearCommunitySubmitCapabilityCache();
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-w6-pro4-zombie-'));
  t.after(() => {
    submitMod.cancelGithubBrowserAuth();
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  const storeFile = path.join(stateDir, submitMod.COMMUNITY_OAUTH_FILENAME);
  let writeHookCalls = 0;

  let resolveTokenFetch = null;
  let capturedTokenSignal = null;
  const startA = await submitMod.startGithubBrowserAuth({
    preferEngine: 'device-flow',
    force: true,
    stateDir,
    useProxy: false,
    oauthBaseUrl: 'https://github.com',
    apiBaseUrl: 'https://api.github.com',
    fetchImpl: async (url, init) => {
      if (url.endsWith('/login/device/code')) {
        return {
          status: 200,
          data: {
            device_code: 'dev_zombie_a',
            user_code: 'ZOMB-0001',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 1
          }
        };
      }
      if (url.endsWith('/login/oauth/access_token')) {
        capturedTokenSignal = init.signal;
        return await new Promise((resolve) => {
          resolveTokenFetch = resolve;
        });
      }
      return { status: 200, data: { login: 'should-never-save' } };
    },
    writeSavedOAuthRecord: () => {
      writeHookCalls += 1;
    }
  });
  assert.equal(startA.ok, true);

  const pollPromiseA = submitMod.pollGithubBrowserAuth({ sessionId: startA.sessionId }, { stateDir });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(capturedTokenSignal);
  assert.equal(capturedTokenSignal.aborted, false);

  const cancelResA = submitMod.cancelGithubBrowserAuth({ sessionId: startA.sessionId });
  assert.equal(cancelResA.ok, true);
  assert.equal(cancelResA.cancelled, true);
  assert.equal(capturedTokenSignal.aborted, true);

  resolveTokenFetch({
    status: 200,
    data: { access_token: 'gho_zombieTokenShouldNeverPersist001', token_type: 'bearer', scope: 'public_repo' }
  });

  const resA = await pollPromiseA;
  assert.equal(resA.ok, true);
  assert.equal(resA.status, 'cancelled');
  assert.equal(writeHookCalls, 0);
  assert.equal(fs.existsSync(storeFile), false);

  let resolveUserFetch = null;
  let capturedUserSignal = null;
  const startB = await submitMod.startGithubBrowserAuth({
    preferEngine: 'device-flow',
    force: true,
    stateDir,
    useProxy: false,
    oauthBaseUrl: 'https://github.com',
    apiBaseUrl: 'https://api.github.com',
    fetchImpl: async (url, init) => {
      if (url.endsWith('/login/device/code')) {
        return {
          status: 200,
          data: {
            device_code: 'dev_zombie_b',
            user_code: 'ZOMB-0002',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 1
          }
        };
      }
      if (url.endsWith('/login/oauth/access_token')) {
        return {
          status: 200,
          data: { access_token: 'gho_zombieTokenDuringUserLookup002', token_type: 'bearer', scope: 'public_repo' }
        };
      }
      if (url.endsWith('/user')) {
        capturedUserSignal = init.signal;
        return await new Promise((resolve) => {
          resolveUserFetch = resolve;
        });
      }
      return { status: 404, data: null };
    }
  });
  assert.equal(startB.ok, true);

  const pollPromiseB = submitMod.pollGithubBrowserAuth({ sessionId: startB.sessionId }, { stateDir });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(capturedUserSignal);
  assert.equal(capturedUserSignal.aborted, false);

  submitMod.disconnectGithubBrowserAuth({ stateDir });
  assert.equal(capturedUserSignal.aborted, true);

  resolveUserFetch({ status: 200, data: { login: 'zombie-user-b' } });

  const resB = await pollPromiseB;
  assert.equal(resB.ok, true);
  assert.equal(resB.status, 'cancelled');
  assert.equal(fs.existsSync(storeFile), false);

  let resolveUserFetchC = null;
  let capturedUserSignalC = null;
  const startC = await submitMod.startGithubBrowserAuth({
    preferEngine: 'device-flow',
    force: true,
    stateDir,
    useProxy: false,
    oauthBaseUrl: 'https://github.com',
    apiBaseUrl: 'https://api.github.com',
    fetchImpl: async (url, init) => {
      if (url.endsWith('/login/device/code')) {
        return {
          status: 200,
          data: {
            device_code: 'dev_zombie_c',
            user_code: 'ZOMB-0003',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 1
          }
        };
      }
      if (url.endsWith('/login/oauth/access_token')) {
        return {
          status: 200,
          data: { access_token: 'gho_zombieTokenClearRecord003', token_type: 'bearer', scope: 'public_repo' }
        };
      }
      if (url.endsWith('/user')) {
        capturedUserSignalC = init.signal;
        return await new Promise((resolve) => {
          resolveUserFetchC = resolve;
        });
      }
      return { status: 404, data: null };
    }
  });
  assert.equal(startC.ok, true);

  const pollPromiseC = submitMod.pollGithubBrowserAuth({ sessionId: startC.sessionId }, { stateDir });
  await new Promise((r) => setTimeout(r, 15));
  submitMod.clearSavedOAuthRecord({ stateDir });
  assert.equal(capturedUserSignalC.aborted, true);
  resolveUserFetchC({ status: 200, data: { login: 'zombie-user-c' } });

  const resC = await pollPromiseC;
  assert.equal(resC.ok, true);
  assert.equal(resC.status, 'cancelled');
  assert.equal(fs.existsSync(storeFile), false);
});

test('R6-07 5: pollGithubBrowserAuth 单会话在途互斥复用锁阻止并发重入触发重复请求与 slow_down', async (t) => {
  submitMod.clearCommunitySubmitCapabilityCache();
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-w6-pro4-inflight-'));
  t.after(() => {
    submitMod.cancelGithubBrowserAuth();
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  let accessTokenCalls = 0;
  let releaseFirstPoll = null;

  const startRes = await submitMod.startGithubBrowserAuth({
    preferEngine: 'device-flow',
    force: true,
    stateDir,
    useProxy: false,
    oauthBaseUrl: 'https://github.com',
    apiBaseUrl: 'https://api.github.com',
    fetchImpl: async (url) => {
      if (url.endsWith('/login/device/code')) {
        return {
          status: 200,
          data: {
            device_code: 'dev_inflight_1',
            user_code: 'LOCK-1234',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 1
          }
        };
      }
      if (url.endsWith('/login/oauth/access_token')) {
        accessTokenCalls += 1;
        if (accessTokenCalls === 1) {
          return await new Promise((resolve) => {
            releaseFirstPoll = resolve;
          });
        }
        return {
          status: 200,
          data: { access_token: 'gho_singleFlightValidToken9999', token_type: 'bearer', scope: 'public_repo' }
        };
      }
      if (url.endsWith('/user')) {
        return { status: 200, data: { login: 'single-flight-user' } };
      }
      return { status: 404, data: null };
    }
  });
  assert.equal(startRes.ok, true);

  const concurrentPolls = [
    submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir }),
    submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir }),
    submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir }),
    submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir })
  ];
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(accessTokenCalls, 1);

  releaseFirstPoll({ status: 200, data: { error: 'slow_down', interval: 10 } });
  const results = await Promise.all(concurrentPolls);
  assert.equal(accessTokenCalls, 1);
  for (const r of results) {
    assert.equal(r.ok, true);
    assert.equal(r.status, 'pending');
    assert.equal(r.slowDown, true);
    assert.equal(r.intervalSec, 10);
  }

  const nextPoll = await submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId }, { stateDir });
  assert.equal(accessTokenCalls, 2);
  assert.equal(nextPoll.ok, true);
  assert.equal(nextPoll.status, 'authorized');
  assert.equal(nextPoll.login, 'single-flight-user');
});

test('R6-07 6: requestGithubJsonAsync 与 requestGithubJsonSingleHopAsync 统一截止时间扣减、signal 中断与 tunnelSocket.destroy 兜底', async (t) => {
  const hopBudgets = [];
  const redirectRes = await submitMod.requestGithubJsonAsync({
    url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues',
    method: 'GET',
    timeoutMs: 160
  }, {
    fetchImpl: async (url, init) => {
      hopBudgets.push(init.timeoutMs);
      if (hopBudgets.length === 1) {
        await new Promise((r) => setTimeout(r, 95));
        return {
          status: 302,
          headers: { location: 'https://api.github.com/repositories/999999/issues' },
          data: null
        };
      }
      await new Promise((r) => setTimeout(r, 180));
      return { status: 200, data: { ok: true } };
    }
  });
  assert.equal(redirectRes.ok, false);
  assert.equal(redirectRes.error, 'timeout');
  assert.equal(hopBudgets.length, 2);
  assert.ok(hopBudgets[1] < hopBudgets[0] - 40);

  const makeMockTunnelSocket = () => {
    const sock = new EventEmitter();
    sock.destroyed = false;
    sock.destroyCalls = 0;
    sock.destroy = () => {
      sock.destroyCalls += 1;
      sock.destroyed = true;
    };
    return sock;
  };

  let capturedReqTimeoutAfterTunnel = null;
  const timeoutSocket = makeMockTunnelSocket();
  const timeoutHopRes = await submitMod.requestGithubJsonSingleHopAsync({
    urlStr: 'https://api.github.com/user',
    method: 'GET',
    headers: { Accept: 'application/json' },
    payloadStr: null,
    tokenToMask: '',
    timeoutMs: 170
  }, {
    useProxy: true,
    resolveProxy: () => ({
      parsed: { isSocks: false, hostname: '127.0.0.1', port: 7890 },
      strict: true,
      proxyMod: {
        openHttpConnectTunnel: async () => {
          await new Promise((r) => setTimeout(r, 70));
          return timeoutSocket;
        }
      }
    }),
    transportMod: {
      request: (reqOpts) => {
        capturedReqTimeoutAfterTunnel = reqOpts.timeout;
        const req = new EventEmitter();
        req.setTimeout = () => {};
        req.destroy = () => {};
        req.end = () => {};
        return req;
      }
    }
  });
  assert.equal(timeoutHopRes.ok, false);
  assert.equal(timeoutHopRes.error, 'timeout');
  assert.ok(capturedReqTimeoutAfterTunnel > 0 && capturedReqTimeoutAfterTunnel <= 125);
  assert.ok(timeoutSocket.destroyCalls >= 1);
  assert.equal(timeoutSocket.destroyed, true);

  const okSocket = makeMockTunnelSocket();
  const okHopRes = await submitMod.requestGithubJsonSingleHopAsync({
    urlStr: 'https://api.github.com/user',
    method: 'GET',
    headers: { Accept: 'application/json' },
    payloadStr: null,
    tokenToMask: '',
    timeoutMs: 500
  }, {
    useProxy: true,
    resolveProxy: () => ({
      parsed: { isSocks: false, hostname: '127.0.0.1', port: 7890 },
      strict: true,
      proxyMod: {
        openHttpConnectTunnel: async () => okSocket
      }
    }),
    transportMod: {
      request: (_reqOpts, cb) => {
        const req = new EventEmitter();
        req.setTimeout = () => {};
        req.destroy = () => {};
        req.end = () => {
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { 'content-type': 'application/json' };
          cb(res);
          res.emit('data', Buffer.from(JSON.stringify({ login: 'tunnel-ok' })));
          res.emit('end');
        };
        return req;
      }
    }
  });
  assert.equal(okHopRes.ok, true);
  assert.equal(okHopRes.data.login, 'tunnel-ok');
  assert.ok(okSocket.destroyCalls >= 1);
  assert.equal(okSocket.destroyed, true);

  let lateResolveTunnel = null;
  const lateSocket = makeMockTunnelSocket();
  const abortCtrl1 = new AbortController();
  const abortedDuringTunnelPromise = submitMod.requestGithubJsonSingleHopAsync({
    urlStr: 'https://api.github.com/user',
    method: 'GET',
    headers: { Accept: 'application/json' },
    payloadStr: null,
    tokenToMask: '',
    timeoutMs: 2000,
    signal: abortCtrl1.signal
  }, {
    useProxy: true,
    resolveProxy: () => ({
      parsed: { isSocks: false, hostname: '127.0.0.1', port: 7890 },
      strict: true,
      proxyMod: {
        openHttpConnectTunnel: () => new Promise((resolve) => {
          lateResolveTunnel = resolve;
        })
      }
    })
  });
  await new Promise((r) => setTimeout(r, 15));
  abortCtrl1.abort();
  const abortedDuringTunnelRes = await abortedDuringTunnelPromise;
  assert.equal(abortedDuringTunnelRes.ok, false);
  assert.equal(abortedDuringTunnelRes.aborted, true);
  assert.equal(abortedDuringTunnelRes.error, 'aborted');
  lateResolveTunnel(lateSocket);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(lateSocket.destroyCalls >= 1);
  assert.equal(lateSocket.destroyed, true);

  const slowServer = http.createServer((_req, _res) => {});
  await new Promise((resolve) => slowServer.listen(0, '127.0.0.1', resolve));
  t.after(() => slowServer.close());
  const slowPort = slowServer.address().port;

  const abortCtrl2 = new AbortController();
  const realHttpPromise = submitMod.requestGithubJsonAsync({
    url: `http://127.0.0.1:${slowPort}/slow`,
    method: 'GET',
    timeoutMs: 5000,
    signal: abortCtrl2.signal
  }, { useProxy: false });
  await new Promise((r) => setTimeout(r, 25));
  const abortStart = Date.now();
  abortCtrl2.abort();
  const realHttpRes = await realHttpPromise;
  assert.equal(realHttpRes.ok, false);
  assert.equal(realHttpRes.aborted, true);
  assert.equal(realHttpRes.error, 'aborted');
  assert.ok(Date.now() - abortStart < 500);
});

test('R6-07 7: gh-web 会话注册到期 unref() 守护清理定时器，到期自动 kill 子进程并清理会话表', async () => {
  submitMod.clearCommunitySubmitCapabilityCache();
  let killCount = 0;
  let unrefCalled = false;

  const origSetTimeout = global.setTimeout;
  const hookedSetTimeout = (fn, ms, ...args) => {
    const timer = origSetTimeout(fn, ms, ...args);
    if (ms === 65 && timer && typeof timer.unref === 'function') {
      const origUnref = timer.unref.bind(timer);
      timer.unref = () => {
        unrefCalled = true;
        return origUnref();
      };
    }
    return timer;
  };
  global.setTimeout = hookedSetTimeout;

  let startRes;
  try {
    startRes = await submitMod.startGithubBrowserAuth({
      preferEngine: 'gh-web',
      force: true,
      ghPath: 'mock-gh',
      ghSessionExpiresMs: 65,
      disableOAuthFileStore: true,
      ghWebSpawner: () => {
        const ch = new EventEmitter();
        ch.stdout = new EventEmitter();
        ch.stderr = new EventEmitter();
        ch.stdin = { write() {} };
        ch.kill = () => { killCount += 1; };
        origSetTimeout(() => {
          ch.stderr.emit('data', '! First copy your one-time code: EXPR-2026\nhttps://github.com/login/device\n');
        }, 10);
        return ch;
      }
    });
  } finally {
    global.setTimeout = origSetTimeout;
  }

  assert.equal(startRes.ok, true);
  assert.equal(startRes.engine, 'gh-web');
  assert.equal(unrefCalled, true);

  await new Promise((r) => setTimeout(r, 110));
  assert.equal(killCount, 1);

  const afterExpirePoll = await submitMod.pollGithubBrowserAuth({ sessionId: startRes.sessionId });
  assert.equal(afterExpirePoll.ok, false);
  assert.equal(afterExpirePoll.status, 'not_found');
});
