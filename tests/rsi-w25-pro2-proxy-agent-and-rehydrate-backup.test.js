'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
const rehydrate = require('../lib/meter-rehydrate');
const modulesCfg = require('../lib/modules-config');

function createIsolatedRehydrateEnv(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const configDir = path.join(root, '.gemini', 'config');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(configDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  return {
    root,
    configDir,
    stateDir,
    hooksDir: path.join(configDir, 'hooks'),
    hooksJsonPath: path.join(configDir, 'hooks.json'),
    geminiMdPath: path.join(root, '.gemini', 'GEMINI.md'),
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

function postLoopback(port, reqPath, body = '{}') {
  return new Promise((resolve, reject) => {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
        Connection: 'close'
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function waitForClose(socket, timeoutMs = 1500) {
  if (!socket || socket.destroyed) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(Boolean(socket.destroyed)), timeoutMs);
    timer.unref?.();
    socket.once('close', () => finish(true));
  });
}

test('R25-03.1: directHttpAgent 在 closeServerOnly 销毁置空并在重启代理时惰性重建全新 keepAlive Agent', async () => {
  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      models: {
        'gemini-neon': {
          displayName: 'Gemini Neon',
          maxTokens: 1000000,
          modelExperiments: {
            experiments: {
              CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                stringValue: JSON.stringify({ max_token_limit: '512000' })
              }
            }
          }
        }
      }
    }));
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  const upstreamUrl = `http://127.0.0.1:${upstreamPort}`;

  const capturedAgents = [];
  const destroyCounts = new WeakMap();
  const origHttpRequest = http.request;

  const trackAgentDestroy = (agent) => {
    if (!agent || destroyCounts.has(agent)) return;
    destroyCounts.set(agent, 0);
    const origDestroy = agent.destroy.bind(agent);
    agent.destroy = (...args) => {
      destroyCounts.set(agent, (destroyCounts.get(agent) || 0) + 1);
      return origDestroy(...args);
    };
  };

  http.request = function wrappedHttpRequest(opts, cb) {
    if (opts && Number(opts.port) === upstreamPort && opts.agent && typeof opts.agent === 'object') {
      trackAgentDestroy(opts.agent);
      capturedAgents.push(opts.agent);
    }
    return origHttpRequest.call(http, opts, cb);
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} }
  });

  try {
    const firstEnable = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 720000 },
      syncLs: false,
      skipProbe: true
    });
    assert.equal(firstEnable.ok, true);
    const port1 = proxy.getStatus().port;
    const res1 = await postLoopback(port1, '/v1internal:fetchAvailableModels');
    assert.equal(res1.status, 200);
    const parsedRes1 = JSON.parse(res1.body);
    const limit1 = JSON.parse(
      parsedRes1.models['gemini-neon'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue
    ).max_token_limit;
    assert.equal(String(limit1), '720000');
    assert.equal(capturedAgents.length, 1);
    const agent1 = capturedAgents[0];
    assert.equal(agent1 instanceof http.Agent, true);
    assert.equal(agent1.keepAlive, true);
    assert.equal(destroyCounts.get(agent1), 0);

    const disabled = await proxy.applyConfig({
      enabled: false,
      syncLs: false
    });
    assert.equal(disabled.ok, true);
    assert.equal(destroyCounts.get(agent1), 1);

    const secondEnable = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 680000 },
      syncLs: false,
      skipProbe: true
    });
    assert.equal(secondEnable.ok, true);
    const port2 = proxy.getStatus().port;
    const res2 = await postLoopback(port2, '/v1internal:fetchAvailableModels');
    assert.equal(res2.status, 200);
    const parsedRes2 = JSON.parse(res2.body);
    const limit2 = JSON.parse(
      parsedRes2.models['gemini-neon'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue
    ).max_token_limit;
    assert.equal(String(limit2), '680000');
    assert.equal(capturedAgents.length, 2);
    const agent2 = capturedAgents[1];
    assert.equal(agent2 instanceof http.Agent, true);
    assert.equal(agent2.keepAlive, true);
    assert.notEqual(agent2, agent1);
    assert.equal(destroyCounts.get(agent2), 0);

    // syncLs is disabled for this local fixture. Never contact a host language server during teardown.
    await proxy.stop({ restoreUpstream: false });
    assert.equal(destroyCounts.get(agent2), 1);
  } finally {
    http.request = origHttpRequest;
    await proxy.stop({ restoreUpstream: false }).catch(() => {});
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test('R25-03.2: directHttpsAgent 在停用重建代理周期中销毁置空并按需创建全新实例', async () => {
  const capturedHttpsAgents = [];
  const destroyCounts = new WeakMap();
  const origHttpsRequest = https.request;

  const trackAgentDestroy = (agent) => {
    if (!agent || destroyCounts.has(agent)) return;
    destroyCounts.set(agent, 0);
    const origDestroy = agent.destroy.bind(agent);
    agent.destroy = (...args) => {
      destroyCounts.set(agent, (destroyCounts.get(agent) || 0) + 1);
      return origDestroy(...args);
    };
  };

  https.request = function wrappedHttpsRequest(opts, cb) {
    if (opts && opts.hostname === '127.0.0.1' && Number(opts.port) === 65432 && opts.agent && typeof opts.agent === 'object') {
      trackAgentDestroy(opts.agent);
      capturedHttpsAgents.push(opts.agent);
      const fakeReq = new EventEmitter();
      fakeReq.destroyed = false;
      fakeReq.setTimeout = () => fakeReq;
      fakeReq.write = () => true;
      fakeReq.destroy = () => { fakeReq.destroyed = true; };
      fakeReq.end = () => {
        const fakeRes = new EventEmitter();
        fakeRes.statusCode = 200;
        fakeRes.headers = { 'content-type': 'application/json' };
        fakeRes.destroyed = false;
        fakeRes.destroy = () => { fakeRes.destroyed = true; };
        fakeRes.resume = () => {};
        setImmediate(() => {
          if (typeof cb === 'function') cb(fakeRes);
          fakeRes.emit('data', Buffer.from(JSON.stringify({
            models: { 'gemini-neon': { maxTokens: 1000000 } }
          })));
          fakeRes.emit('end');
          fakeReq.emit('close');
        });
      };
      return fakeReq;
    }
    return origHttpsRequest.call(https, opts, cb);
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl: 'https://127.0.0.1:65432',
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} }
  });

  try {
    await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 640000 },
      syncLs: false,
      skipProbe: true
    });
    const res1 = await postLoopback(proxy.getStatus().port, '/v1internal:fetchAvailableModels');
    assert.equal(res1.status, 200);
    assert.equal(capturedHttpsAgents.length, 1);
    const httpsAgent1 = capturedHttpsAgents[0];
    assert.equal(httpsAgent1 instanceof https.Agent, true);
    assert.equal(httpsAgent1.keepAlive, true);

    await proxy.applyConfig({ enabled: false, syncLs: false });
    assert.equal(destroyCounts.get(httpsAgent1), 1);

    await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 640000 },
      syncLs: false,
      skipProbe: true
    });
    const res2 = await postLoopback(proxy.getStatus().port, '/v1internal:fetchAvailableModels');
    assert.equal(res2.status, 200);
    assert.equal(capturedHttpsAgents.length, 2);
    const httpsAgent2 = capturedHttpsAgents[1];
    assert.equal(httpsAgent2 instanceof https.Agent, true);
    assert.notEqual(httpsAgent2, httpsAgent1);
    assert.equal(destroyCounts.get(httpsAgent2), 0);

    // syncLs is disabled for this local fixture. Never contact a host language server during teardown.
    await proxy.stop({ restoreUpstream: false });
    assert.equal(destroyCounts.get(httpsAgent2), 1);
  } finally {
    https.request = origHttpsRequest;
    await proxy.stop({ restoreUpstream: false }).catch(() => {});
  }
});

test('R25-03.3: probeUpstream 在成功、5xx 失败与超时场景下统一销毁一次性 tunnelAgent 与隧道套接字零泄漏', async () => {
  let upstreamMode = 'ok';
  const upstream = http.createServer((req, res) => {
    req.resume();
    if (upstreamMode === 'hang') {
      return;
    }
    if (upstreamMode === 'error503') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end('{"error":"unavailable"}');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"models":{}}');
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;

  const connectSockets = [];
  const connectProxy = http.createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  connectProxy.on('connect', (_req, clientSocket, head) => {
    const remoteSocket = net.connect(upstreamPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length > 0) remoteSocket.write(head);
      remoteSocket.pipe(clientSocket);
      clientSocket.pipe(remoteSocket);
    });
    const closeBoth = () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!remoteSocket.destroyed) remoteSocket.destroy();
    };
    clientSocket.on('error', closeBoth);
    remoteSocket.on('error', closeBoth);
    clientSocket.on('close', closeBoth);
    remoteSocket.on('close', closeBoth);
    connectSockets.push({ clientSocket, remoteSocket });
  });
  await new Promise((resolve) => connectProxy.listen(0, '127.0.0.1', resolve));
  const proxyPort = connectProxy.address().port;

  const tunnelAgents = [];
  const origHttpRequest = http.request;
  http.request = function spyProbeHttpRequest(opts, cb) {
    if (opts && Number(opts.port) === upstreamPort && opts.agent && typeof opts.agent === 'object') {
      const record = { agent: opts.agent, destroyCalls: 0, tunneledSocket: null };
      const origCreateConnection = opts.agent.createConnection.bind(opts.agent);
      opts.agent.createConnection = (...args) => {
        const sock = origCreateConnection(...args);
        record.tunneledSocket = sock;
        return sock;
      };
      const origDestroy = opts.agent.destroy.bind(opts.agent);
      opts.agent.destroy = (...args) => {
        record.destroyCalls += 1;
        return origDestroy(...args);
      };
      tunnelAgents.push(record);
    }
    return origHttpRequest.call(http, opts, cb);
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl: `http://cloudcode-pa.googleapis.com:${upstreamPort}`,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: {
      proxyUrl: `http://127.0.0.1:${proxyPort}`,
      noProxy: '',
      _env: {}
    }
  });

  try {
    upstreamMode = 'ok';
    const okRes = await proxy.probeUpstream({ timeoutMs: 2000 });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.httpStatus, 200);
    assert.equal(tunnelAgents.length, 1);
    assert.ok(tunnelAgents[0].destroyCalls >= 1);
    assert.equal(Boolean(tunnelAgents[0].tunneledSocket?.destroyed), true);
    assert.equal(await waitForClose(connectSockets[0].clientSocket), true);

    upstreamMode = 'error503';
    const failRes = await proxy.probeUpstream({ timeoutMs: 2000 });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.httpStatus, 503);
    assert.equal(tunnelAgents.length, 2);
    assert.ok(tunnelAgents[1].destroyCalls >= 1);
    assert.equal(Boolean(tunnelAgents[1].tunneledSocket?.destroyed), true);
    assert.equal(await waitForClose(connectSockets[1].clientSocket), true);

    upstreamMode = 'hang';
    const timeoutRes = await proxy.probeUpstream({ timeoutMs: 120 });
    assert.equal(timeoutRes.ok, false);
    assert.equal(tunnelAgents.length, 3);
    assert.ok(tunnelAgents[2].destroyCalls >= 1);
    assert.equal(Boolean(tunnelAgents[2].tunneledSocket?.destroyed), true);
    assert.equal(await waitForClose(connectSockets[2].clientSocket), true);
  } finally {
    http.request = origHttpRequest;
    for (const pair of connectSockets) {
      try { pair.clientSocket.destroy(); } catch {}
      try { pair.remoteSocket.destroy(); } catch {}
    }
    await proxy.stop({ restoreUpstream: false }).catch(() => {});
    await new Promise((resolve) => connectProxy.close(resolve));
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test('R25-04.1: 关闭防沉默叮嘱完整原子还原外部 GEMINI.md.external.bak 与外部脚本备份并清零状态位（同步与异步）', async () => {
  for (const mode of ['sync', 'async']) {
    const env = createIsolatedRehydrateEnv(`acv-r25-nudge-restore-${mode}-`);
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_METER_STATE_DIR = env.stateDir;
    try {
      fs.mkdirSync(env.hooksDir, { recursive: true });
      const nudgeScriptPath = path.join(env.hooksDir, rehydrate.NUDGE_SCRIPT_FILENAME);
      const extScriptBakPath = nudgeScriptPath + rehydrate.EXTERNAL_BAK_SUFFIX;
      const extGeminiBakPath = env.geminiMdPath + rehydrate.EXTERNAL_BAK_SUFFIX;

      const initialHooks = {
        herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] }
      };
      fs.writeFileSync(env.hooksJsonPath, JSON.stringify(initialHooks, null, 2) + '\n', 'utf8');

      const externalScriptContent = '# external agy-harness-hooks silent_turn_nudge.py\nprint("{}")\n';
      fs.writeFileSync(nudgeScriptPath, externalScriptContent, 'utf8');

      const externalGeminiMd = [
        '# User Header',
        '- Keep output concise.',
        '',
        rehydrate.EXT_GEMINI_MD_BEGIN_MARKER,
        '## External Anti-Silence Rule',
        '- External nudge body',
        rehydrate.EXT_GEMINI_MD_END_MARKER,
        '',
        '# User Footer',
        '- Always verify.'
      ].join('\n') + '\n';
      fs.writeFileSync(env.geminiMdPath, externalGeminiMd, 'utf8');

      const opts = {
        configDir: env.configDir,
        stateDir: env.stateDir,
        geminiMdPath: env.geminiMdPath,
        _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' }),
        _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
      };

      const enableRes = mode === 'sync'
        ? rehydrate.applyAntiSilenceNudge(opts)
        : await rehydrate.applyAntiSilenceNudgeAsync(opts);
      assert.equal(enableRes.ok, true);
      assert.equal(enableRes.adoptedExternalBackup, true);
      assert.equal(enableRes.adoptedExternalGeminiMdBackup, true);
      assert.equal(fs.existsSync(extScriptBakPath), true);
      assert.equal(fs.existsSync(extGeminiBakPath), true);
      assert.equal(fs.readFileSync(extGeminiBakPath, 'utf8'), externalGeminiMd);
      assert.equal(fs.readFileSync(env.geminiMdPath, 'utf8').includes(rehydrate.EXT_GEMINI_MD_BEGIN_MARKER), false);
      assert.equal(fs.readFileSync(env.geminiMdPath, 'utf8').includes(rehydrate.GEMINI_MD_BEGIN_MARKER), true);

      const disableOpts = { ...opts, restoreExternalBackup: true };
      const disableRes = mode === 'sync'
        ? rehydrate.disableAntiSilenceNudge(disableOpts)
        : await rehydrate.disableAntiSilenceNudgeAsync(disableOpts);
      assert.equal(disableRes.ok, true);
      assert.equal(disableRes.changed, true);
      assert.equal(disableRes.restoredExternalBackup, true);
      assert.equal(disableRes.restoredExternalGeminiMdBackup, true);

      assert.equal(fs.existsSync(nudgeScriptPath), true);
      assert.equal(fs.readFileSync(nudgeScriptPath, 'utf8'), externalScriptContent);
      assert.equal(fs.existsSync(extScriptBakPath), false);

      assert.equal(fs.existsSync(env.geminiMdPath), true);
      assert.equal(fs.readFileSync(env.geminiMdPath, 'utf8'), externalGeminiMd);
      assert.equal(fs.existsSync(extGeminiBakPath), false);

      assert.equal(disableRes.status.enabled, false);
      assert.equal(disableRes.status.geminiMdManaged, false);
      assert.equal(disableRes.status.adoptedExternalBackup, false);
      assert.equal(disableRes.status.adoptedExternalGeminiMdBackup, false);
      assert.equal(disableRes.status.externalBackupPath, null);
      assert.equal(disableRes.status.externalGeminiMdBackupPath, null);

      const persistedCfg = modulesCfg.loadModulesConfig({ stateDir: env.stateDir });
      assert.equal(persistedCfg.modules.antiSilenceNudge.adoptedExternalBackup, false);
      assert.equal(persistedCfg.modules.antiSilenceNudge.adoptedExternalGeminiMdBackup, false);
      assert.deepEqual(JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8')), initialHooks);
    } finally {
      if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
      else delete process.env.AG_METER_STATE_DIR;
      env.cleanup();
    }
  }
});

test('R25-04.2: GEMINI.md.external.bak 为符号链接或异常二进制时关闭防沉默叮嘱拒绝还原该备份并安全剥离规则块', () => {
  const env = createIsolatedRehydrateEnv('acv-r25-nudge-bak-guard-');
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = env.stateDir;
  try {
    const extGeminiBakPath = env.geminiMdPath + rehydrate.EXTERNAL_BAK_SUFFIX;
    const initialMd = [
      '# Keep Me',
      '',
      rehydrate.EXT_GEMINI_MD_BEGIN_MARKER,
      '## Old Ext Rule',
      rehydrate.EXT_GEMINI_MD_END_MARKER
    ].join('\n') + '\n';
    fs.writeFileSync(env.geminiMdPath, initialMd, 'utf8');

    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' }),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };

    const enableRes = rehydrate.applyAntiSilenceNudge(opts);
    assert.equal(enableRes.ok, true);
    assert.equal(fs.existsSync(extGeminiBakPath), true);

    const outsideSecret = path.join(env.root, 'outside-secret.txt');
    fs.writeFileSync(outsideSecret, 'TOP_SECRET_DO_NOT_RESTORE\n', 'utf8');
    fs.unlinkSync(extGeminiBakPath);

    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideSecret, extGeminiBakPath, 'file');
      symlinkCreated = true;
    } catch {
      fs.writeFileSync(extGeminiBakPath, Buffer.from([0x41, 0x00, 0x42, 0x00]));
    }

    const disableRes = rehydrate.disableAntiSilenceNudge(opts);
    assert.equal(disableRes.ok, true);
    assert.equal(disableRes.restoredExternalGeminiMdBackup, false);
    const mdAfter = fs.readFileSync(env.geminiMdPath, 'utf8');
    assert.equal(mdAfter.includes('TOP_SECRET_DO_NOT_RESTORE'), false);
    assert.equal(mdAfter.includes(rehydrate.GEMINI_MD_BEGIN_MARKER), false);
    assert.equal(mdAfter.includes('# Keep Me'), true);
    if (symlinkCreated) {
      assert.equal(fs.lstatSync(extGeminiBakPath).isSymbolicLink(), true);
    }
  } finally {
    if (prevStateDir !== undefined) process.env.AG_METER_STATE_DIR = prevStateDir;
    else delete process.env.AG_METER_STATE_DIR;
    env.cleanup();
  }
});

test('R25-04.3: Windows py -3 探测完整透传 cand.args 且返回真实 parsed.executable 绝对路径（同步与异步）', async () => {
  const origExecFileSync = childProcess.execFileSync;
  const origExecFile = childProcess.execFile;
  const prevAgMeterPython = process.env.AG_METER_PYTHON;
  delete process.env.AG_METER_PYTHON;

  const expectedExe = 'C:\\Users\\tester\\AppData\\Local\\Programs\\Python\\Python312\\python.exe';
  const syncCalls = [];
  const asyncCalls = [];

  childProcess.execFileSync = (cmd, args, opts) => {
    if (cmd === 'python' || cmd === 'python3' || cmd === 'py') {
      syncCalls.push({ cmd, args: Array.isArray(args) ? [...args] : [] });
      if (cmd === 'py' && Array.isArray(args) && args[0] === '-3' && args[1] === '-c') {
        return `3.12|${expectedExe}\n`;
      }
      if (cmd === 'py') {
        return '2.7|C:\\Python27\\python.exe\n';
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    }
    return origExecFileSync.call(childProcess, cmd, args, opts);
  };

  childProcess.execFile = (cmd, args, opts, cb) => {
    const callback = typeof opts === 'function' ? opts : cb;
    if (cmd === 'python' || cmd === 'python3' || cmd === 'py') {
      asyncCalls.push({ cmd, args: Array.isArray(args) ? [...args] : [] });
      if (cmd === 'py' && Array.isArray(args) && args[0] === '-3' && args[1] === '-c') {
        setImmediate(() => callback(null, `3.12|${expectedExe}\n`, ''));
        return {};
      }
      if (cmd === 'py') {
        setImmediate(() => callback(null, '2.7|C:\\Python27\\python.exe\n', ''));
        return {};
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      setImmediate(() => callback(err, '', ''));
      return {};
    }
    return origExecFile.call(childProcess, cmd, args, opts, cb);
  };

  try {
    rehydrate.clearPythonProbeCache();
    const syncRes = rehydrate.resolvePython310({ platform: 'win32', envPath: 'C:\\Windows\\System32' });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.version, '3.12');
    assert.equal(syncRes.executable, expectedExe);
    assert.equal(syncRes.command, expectedExe);
    assert.notEqual(syncRes.command, 'py');

    const pySyncCall = syncCalls.find((c) => c.cmd === 'py');
    assert.ok(pySyncCall);
    assert.equal(pySyncCall.args[0], '-3');
    assert.equal(pySyncCall.args[1], '-c');

    const hookCmd = rehydrate.buildHookCommand(
      syncRes.command,
      'C:/Users/tester/.gemini/config/hooks/silent_turn_nudge.py',
      'win32'
    );
    assert.equal(hookCmd.startsWith('py '), false);
    assert.equal(hookCmd.includes('Python312\\python.exe'), true);

    rehydrate.clearPythonProbeCache();
    const asyncRes = await rehydrate.resolvePython310Async({ platform: 'win32', envPath: 'C:\\Windows\\System32' });
    assert.equal(asyncRes.ok, true);
    assert.equal(asyncRes.version, '3.12');
    assert.equal(asyncRes.executable, expectedExe);
    assert.equal(asyncRes.command, expectedExe);
    assert.notEqual(asyncRes.command, 'py');

    const pyAsyncCall = asyncCalls.find((c) => c.cmd === 'py');
    assert.ok(pyAsyncCall);
    assert.equal(pyAsyncCall.args[0], '-3');
    assert.equal(pyAsyncCall.args[1], '-c');
  } finally {
    childProcess.execFileSync = origExecFileSync;
    childProcess.execFile = origExecFile;
    if (prevAgMeterPython !== undefined) process.env.AG_METER_PYTHON = prevAgMeterPython;
    else delete process.env.AG_METER_PYTHON;
    rehydrate.clearPythonProbeCache();
  }
});
