'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const EventEmitter = require('node:events');

const launcher = require('../lib/meter-cli-launcher');
const companion = require('../lib/meter-cli-companion');

function createTempSandbox(prefix = 'acv-r35-cli-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildLargeTranscriptLine(workspacePath, paddingBytes) {
  const skillsFiller = 'S'.repeat(Math.floor(paddingBytes * 0.65));
  const rulesFiller = 'R'.repeat(Math.max(0, paddingBytes - skillsFiller.length));
  const content = [
    `<skills>\n${skillsFiller}\n</skills>`,
    `<user_rules>\n${rulesFiller}\n</user_rules>`,
    '<user_information>',
    'The USER OS version is windows.',
    'Active Workspaces:',
    `- ${workspacePath}`,
    `Command Working Directory: ${workspacePath}`,
    '</user_information>'
  ].join('\n');
  return JSON.stringify({ role: 'user', content }) + '\n';
}

test('R35-01: extractWorkspaceFromTranscriptFile 按 64KB 分块渐进扫描直至命中工作区或首条记录结束（上限 256KB）并透传 options._fs', async (t) => {
  const root = createTempSandbox('acv-r35-transcript-');
  t.after(() => {
    launcher.conversationWorkspaces.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  assert.equal(launcher.TRANSCRIPT_WORKSPACE_SCAN_CHUNK_BYTES, 64 * 1024);
  assert.equal(launcher.TRANSCRIPT_WORKSPACE_SCAN_MAX_BYTES, 256 * 1024);

  const wsNested = path.join(root, 'next-workspace', 'repo-alpha');
  fs.mkdirSync(wsNested, { recursive: true });

  const transcript72k = path.join(root, 'transcript-72k.jsonl');
  const firstLine72k = buildLargeTranscriptLine(wsNested, 72 * 1024);
  const trailingNoise = JSON.stringify({ role: 'assistant', content: 'A'.repeat(220 * 1024) }) + '\n';
  fs.writeFileSync(transcript72k, firstLine72k + trailingNoise, 'utf8');

  const readSizes72k = [];
  const spyFs72k = {
    ...fs,
    readSync: (fd, buffer, offset, length, position) => {
      readSizes72k.push({ length, position });
      return fs.readSync(fd, buffer, offset, length, position);
    }
  };
  const extracted72k = launcher.extractWorkspaceFromTranscriptFile(transcript72k, { _fs: spyFs72k });
  assert.equal(extracted72k, path.resolve(wsNested));
  assert.equal(readSizes72k.length, 2);
  assert.equal(readSizes72k[0].length, 64 * 1024);
  assert.equal(readSizes72k[0].position, 0);
  assert.equal(readSizes72k[1].length, 64 * 1024);
  assert.equal(readSizes72k[1].position, 64 * 1024);

  const boundaryPrefix = '{"role":"user","content":"<skills>';
  const infoMarker = '</skills>\\n<user_information>\\nCommand Working Directory: ';
  const escapedWs = JSON.stringify(wsNested).slice(1, -1);
  const targetStart = 64 * 1024 - Math.floor(escapedWs.length / 2);
  const fillerLen = Math.max(16, targetStart - Buffer.byteLength(boundaryPrefix + infoMarker, 'utf8'));
  const boundaryLine = boundaryPrefix
    + 'X'.repeat(fillerLen)
    + infoMarker
    + escapedWs
    + '\\nApp Data Directory: /tmp/app\\n</user_information>"}\n';
  const boundaryTranscript = path.join(root, 'transcript-boundary.jsonl');
  fs.writeFileSync(boundaryTranscript, boundaryLine, 'utf8');
  const extractedBoundary = launcher.extractWorkspaceFromTranscriptFile(boundaryTranscript, { _fs: spyFs72k });
  assert.equal(extractedBoundary, path.resolve(wsNested));

  const shortFirstLineNoWs = JSON.stringify({ role: 'user', content: 'P'.repeat(8 * 1024) }) + '\n';
  const secondLineHuge = JSON.stringify({ role: 'assistant', content: 'Q'.repeat(240 * 1024) }) + '\n';
  const earlyStopTranscript = path.join(root, 'transcript-first-record-end.jsonl');
  fs.writeFileSync(earlyStopTranscript, shortFirstLineNoWs + secondLineHuge, 'utf8');
  const earlyStopReads = [];
  const earlyStopFs = {
    ...fs,
    readSync: (fd, buffer, offset, length, position) => {
      earlyStopReads.push({ length, position });
      return fs.readSync(fd, buffer, offset, length, position);
    }
  };
  const extractedNoWs = launcher.extractWorkspaceFromTranscriptFile(earlyStopTranscript, { _fs: earlyStopFs });
  assert.equal(extractedNoWs, null);
  assert.equal(earlyStopReads.length, 1);

  const capReads = [];
  const hugeVirtualBuf = Buffer.from('{"role":"user","content":"' + 'M'.repeat(380 * 1024), 'utf8');
  const virtualCapFs = {
    existsSync: () => true,
    statSync: () => ({ isFile: () => true, isDirectory: () => false }),
    openSync: () => 77,
    readSync: (_fd, buffer, offset, length, position) => {
      capReads.push({ length, position });
      const slice = hugeVirtualBuf.subarray(position, position + length);
      slice.copy(buffer, offset);
      return slice.length;
    },
    closeSync: () => {}
  };
  const capRes = launcher.extractWorkspaceFromTranscriptFile('/virtual/huge-no-newline.jsonl', { _fs: virtualCapFs });
  assert.equal(capRes, null);
  assert.equal(capReads.length, 4);
  const totalCapBytes = capReads.reduce((sum, item) => sum + item.length, 0);
  assert.equal(totalCapBytes, 256 * 1024);

  const virtualHome = path.join(root, 'virtual-only-home');
  const virtualAgCliDir = path.join(virtualHome, '.gemini', 'antigravity-cli');
  const virtualCascadeId = '11111111-2222-4333-8444-555555555555';
  const virtualWs = path.join(root, 'virtual-only-workspace');
  const virtualTranscriptPath = path.resolve(
    virtualAgCliDir,
    'brain',
    virtualCascadeId,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  );
  const virtualTranscriptBuf = Buffer.from(buildLargeTranscriptLine(virtualWs, 90 * 1024), 'utf8');
  let closedFds = 0;
  const pureVirtualFs = {
    existsSync: (p) => {
      const rp = path.resolve(p);
      return rp === path.resolve(virtualTranscriptPath) || rp === path.resolve(virtualWs);
    },
    statSync: (p) => {
      const rp = path.resolve(p);
      if (rp === path.resolve(virtualTranscriptPath)) {
        return { isFile: () => true, isDirectory: () => false };
      }
      if (rp === path.resolve(virtualWs)) {
        return { isFile: () => false, isDirectory: () => true };
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    readdirSync: () => [],
    openSync: (p) => {
      assert.equal(path.resolve(p), path.resolve(virtualTranscriptPath));
      return 91;
    },
    readSync: (_fd, buffer, offset, length, position) => {
      const slice = virtualTranscriptBuf.subarray(position, position + length);
      slice.copy(buffer, offset);
      return slice.length;
    },
    closeSync: (fd) => {
      assert.equal(fd, 91);
      closedFds += 1;
    }
  };

  launcher.conversationWorkspaces.clear();
  const wsFromVirtual = await launcher.resolveCliWorkspace({
    cascadeId: virtualCascadeId,
    homeDir: virtualHome,
    agCliDir: virtualAgCliDir,
    agDir: path.join(virtualHome, '.gemini', 'antigravity'),
    _fs: pureVirtualFs
  });
  assert.equal(wsFromVirtual.ok, true);
  assert.equal(wsFromVirtual.source, 'conversation_transcript');
  assert.equal(wsFromVirtual.cwd, path.resolve(virtualWs));
  assert.equal(closedFds, 1);
});

test('R35-01: resolveCliWorkspace 支持解析 2.43.1 双栏复合 cascadeId（优先提取焦点或有效 UUID）', async (t) => {
  const root = createTempSandbox('acv-r35-split-cascade-');
  t.after(() => {
    launcher.conversationWorkspaces.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const homeDir = path.join(root, 'home');
  const agCliDir = path.join(homeDir, '.gemini', 'antigravity-cli');
  const agDir = path.join(homeDir, '.gemini', 'antigravity');
  const wsLeft = path.join(root, 'ws-left-pane');
  const wsRight = path.join(root, 'ws-right-pane');
  for (const d of [homeDir, agCliDir, agDir, wsLeft, wsRight]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const leftUuid = 'aaaaaaaa-1111-4111-8111-111111111111';
  const rightUuid = 'bbbbbbbb-2222-4222-8222-222222222222';
  const emptyUuid = 'cccccccc-3333-4333-8333-333333333333';

  const writeTranscript = (cid, targetWs) => {
    const tFile = path.join(agCliDir, 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl');
    fs.mkdirSync(path.dirname(tFile), { recursive: true });
    fs.writeFileSync(tFile, buildLargeTranscriptLine(targetWs, 42 * 1024), 'utf8');
  };

  writeTranscript(leftUuid, wsLeft);
  writeTranscript(rightUuid, wsRight);

  launcher.conversationWorkspaces.clear();
  const focusViaOption = await launcher.resolveCliWorkspace({
    cascadeId: `${leftUuid}+${rightUuid}`,
    focusedCascadeId: rightUuid,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(focusViaOption.ok, true);
  assert.equal(focusViaOption.source, 'conversation_transcript');
  assert.equal(focusViaOption.cwd, path.resolve(wsRight));

  launcher.conversationWorkspaces.clear();
  const focusViaInlineQuery = await launcher.resolveCliWorkspace({
    cascadeId: `/c/${leftUuid}+${rightUuid}?focused=${rightUuid}`,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(focusViaInlineQuery.ok, true);
  assert.equal(focusViaInlineQuery.cwd, path.resolve(wsRight));

  launcher.conversationWorkspaces.clear();
  const fallbackValidRight = await launcher.resolveCliWorkspace({
    cascadeId: `${emptyUuid}+${rightUuid}`,
    homeDir,
    agCliDir,
    agDir,
    _connectLocalApi: async () => {
      throw new Error('local api offline in test');
    }
  });
  assert.equal(fallbackValidRight.ok, true);
  assert.equal(fallbackValidRight.source, 'conversation_transcript');
  assert.equal(fallbackValidRight.cwd, path.resolve(wsRight));

  launcher.conversationWorkspaces.clear();
  const blankSplitPane = await launcher.resolveCliWorkspace({
    cascadeId: `_new+${leftUuid}`,
    focused: '_new',
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(blankSplitPane.ok, true);
  assert.equal(blankSplitPane.cwd, path.resolve(wsLeft));
});

test('R35-01: launchCliSession 预算键精确优先与前缀长度降序匹配、POSIX 双套大小写代理导出及 stateDir 回退 getStateDir()', async (t) => {
  const root = createTempSandbox('acv-r35-launch-prefs-');
  const prevStateDirEnv = process.env.AG_METER_STATE_DIR;
  t.after(() => {
    if (prevStateDirEnv === undefined) {
      delete process.env.AG_METER_STATE_DIR;
    } else {
      process.env.AG_METER_STATE_DIR = prevStateDirEnv;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  const fallbackStateDir = path.join(root, 'fallback-state-dir');
  const wsDir = path.join(root, 'workspace');
  fs.mkdirSync(fallbackStateDir, { recursive: true });
  fs.mkdirSync(wsDir, { recursive: true });

  process.env.AG_METER_STATE_DIR = fallbackStateDir;

  fs.writeFileSync(
    path.join(fallbackStateDir, 'custom_plan_v1.json'),
    JSON.stringify({
      version: '1.1.0',
      contextScopeMode: 'per_model',
      contextPreferences: {
        'gemini-4': { mode: 'fixed', limitTokens: 128000 },
        'gemini-4-carbon': { mode: 'fixed', limitTokens: 200000 },
        'gemini-4-carbon-high': { mode: 'fixed', limitTokens: 1000000 }
      }
    }),
    'utf8'
  );

  fs.writeFileSync(
    path.join(fallbackStateDir, 'modules.json'),
    JSON.stringify({
      modules: {
        proxy: {
          enabled: true,
          httpProxy: 'http://127.0.0.1:17890',
          allProxy: 'socks5://127.0.0.1:17891',
          noProxy: 'localhost,127.0.0.1,internal.local'
        }
      }
    }),
    'utf8'
  );

  const fakeCli = path.join(root, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.writeFileSync(fakeCli, '#!/bin/sh\necho ok\n', { mode: 0o755 });

  const exactHigh = await launcher.launchCliSession({
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon-high',
    dryRun: true
  });
  assert.equal(exactHigh.ok, true);
  assert.equal(exactHigh.env.AG_CONTEXT_LIMIT, '1000000');

  const exactBase = await launcher.launchCliSession({
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon',
    dryRun: true
  });
  assert.equal(exactBase.ok, true);
  assert.equal(exactBase.env.AG_CONTEXT_LIMIT, '200000');

  const longestPrefixHigh = await launcher.launchCliSession({
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon-high-experimental',
    dryRun: true
  });
  assert.equal(longestPrefixHigh.ok, true);
  assert.equal(longestPrefixHigh.env.AG_CONTEXT_LIMIT, '1000000');

  const midPrefixBase = await launcher.launchCliSession({
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon-low',
    dryRun: true
  });
  assert.equal(midPrefixBase.ok, true);
  assert.equal(midPrefixBase.env.AG_CONTEXT_LIMIT, '200000');

  const macInspect = await launcher.launchCliSession({
    platform: 'darwin',
    _inspectAppleScript: true,
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon-high',
    env: {
      AG_METER_STATE_DIR: fallbackStateDir
    }
  });
  assert.equal(macInspect.ok, true);
  assert.match(macInspect.shellCmd, /AG_CONTEXT_LIMIT='1000000'/);
  assert.match(macInspect.shellCmd, /HTTP_PROXY='http:\/\/127\.0\.0\.1:17890'/);
  assert.match(macInspect.shellCmd, /http_proxy='http:\/\/127\.0\.0\.1:17890'/);
  assert.match(macInspect.shellCmd, /HTTPS_PROXY='http:\/\/127\.0\.0\.1:17890'/);
  assert.match(macInspect.shellCmd, /https_proxy='http:\/\/127\.0\.0\.1:17890'/);
  assert.match(macInspect.shellCmd, /ALL_PROXY='socks5:\/\/127\.0\.0\.1:17891'/);
  assert.match(macInspect.shellCmd, /all_proxy='socks5:\/\/127\.0\.0\.1:17891'/);
  assert.match(macInspect.shellCmd, /NO_PROXY='[^']*internal\.local[^']*'/);
  assert.match(macInspect.shellCmd, /no_proxy='[^']*internal\.local[^']*'/);

  const linuxInspect = await launcher.launchCliSession({
    platform: 'linux',
    _inspectLinuxCommand: true,
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    model: 'gemini-4-carbon-high',
    env: {
      AG_METER_STATE_DIR: path.join(root, 'empty-state'),
      HTTP_PROXY: 'http://127.0.0.1:18888',
      HTTPS_PROXY: 'http://127.0.0.1:18888',
      ALL_PROXY: 'socks5://127.0.0.1:18889',
      NO_PROXY: 'localhost,127.0.0.1'
    }
  });
  assert.equal(linuxInspect.ok, true);
  assert.match(linuxInspect.shellCmd, /HTTP_PROXY='http:\/\/127\.0\.0\.1:18888'/);
  assert.match(linuxInspect.shellCmd, /http_proxy='http:\/\/127\.0\.0\.1:18888'/);
  assert.match(linuxInspect.shellCmd, /HTTPS_PROXY='http:\/\/127\.0\.0\.1:18888'/);
  assert.match(linuxInspect.shellCmd, /https_proxy='http:\/\/127\.0\.0\.1:18888'/);
  assert.match(linuxInspect.shellCmd, /ALL_PROXY='socks5:\/\/127\.0\.0\.1:18889'/);
  assert.match(linuxInspect.shellCmd, /all_proxy='socks5:\/\/127\.0\.0\.1:18889'/);
  assert.match(linuxInspect.shellCmd, /NO_PROXY='localhost,127\.0\.0\.1'/);
  assert.match(linuxInspect.shellCmd, /no_proxy='localhost,127\.0\.0\.1'/);

  const spawnedWin = [];
  const winFallbackStateRes = await launcher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: wsDir,
    homeDir: root,
    helperPath: path.join(root, 'missing-helper.exe'),
    model: 'gemini-4-carbon-high',
    _spawn: (cmd, args, opts) => {
      spawnedWin.push({ cmd, args, opts });
      return { pid: 54321, unref() {} };
    }
  });
  assert.equal(winFallbackStateRes.ok, true);
  assert.equal(spawnedWin.length, 1);
  assert.equal(path.dirname(path.resolve(winFallbackStateRes.probeFile)), path.resolve(fallbackStateDir));
  assert.equal(path.dirname(path.resolve(spawnedWin[0].args[2])), path.resolve(fallbackStateDir));
});

test('R35-02: runAsWrapper 在 opts.cwd 不存在回退 safeCwd 时将进程注册表与轮询 resolveSessionForCwd 统一对齐 safeCwd', (t) => {
  const root = createTempSandbox('acv-r35-wrapper-cwd-');
  const origCwd = process.cwd();
  t.after(() => {
    try { process.chdir(origCwd); } catch {}
    companion.clearCompanionCaches();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const safeWorkspace = path.join(root, 'safe-fallback-workspace');
  const stateDir = path.join(root, 'state');
  const agCliDir = path.join(root, 'ag-cli');
  const agDir = path.join(root, 'ag-desktop');
  for (const d of [safeWorkspace, stateDir, agCliDir, agDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  process.chdir(safeWorkspace);
  const resolvedSafeCwd = fs.realpathSync.native
    ? fs.realpathSync.native(process.cwd())
    : path.resolve(process.cwd());
  const missingCwd = path.join(root, 'non-existent-dir', 'missing-child');
  const fakeChildPid = process.pid;

  const resumeSessionId = 'dddddddd-5555-4555-8555-555555555555';
  const mockStdoutResume = { isTTY: true, writes: [], write(s) { this.writes.push(s); } };
  const fakeChildResume = new EventEmitter();
  fakeChildResume.pid = fakeChildPid;
  fakeChildResume.kill = () => {};

  const wrapResume = companion.runCompanion({
    runTarget: 'agy',
    runArgs: ['--conversation', resumeSessionId, '--model', 'gemini-4-carbon-high'],
    cwd: missingCwd,
    stateDir,
    agCliDir,
    agDir,
    interval: 60000,
    noProcessExit: true,
    forceInteractive: true,
    stdout: mockStdoutResume,
    _spawn: (_cmd, _args, spawnOpts) => {
      assert.equal(path.resolve(spawnOpts.cwd), path.resolve(process.cwd()));
      return fakeChildResume;
    }
  });

  try {
    const childBinding = companion.getProcessSessionBinding(fakeChildPid, { stateDir });
    assert.ok(childBinding);
    assert.equal(childBinding.sessionId, resumeSessionId);
    assert.equal(
      companion.normalizeWorkspacePathForPlatform(childBinding.cwd),
      companion.normalizeWorkspacePathForPlatform(resolvedSafeCwd)
    );
  } finally {
    wrapResume.stop();
  }

  const activeSessionId = 'eeeeeeee-6666-4666-8666-666666666666';
  const transcriptPath = path.join(agCliDir, 'brain', activeSessionId, '.system_generated', 'logs', 'transcript.jsonl');
  fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
  fs.writeFileSync(
    transcriptPath,
    buildLargeTranscriptLine(resolvedSafeCwd, 2048)
      + JSON.stringify({
        step_index: 1,
        type: 'MODEL_RESPONSE',
        model: 'gemini-4-carbon-high',
        usage: { input_tokens: 42000, cache_read_input_tokens: 0, output_tokens: 500 }
      }) + '\n',
    'utf8'
  );

  const mockStdoutPoll = { isTTY: true, writes: [], write(s) { this.writes.push(s); } };
  const fakeChildPoll = new EventEmitter();
  fakeChildPoll.pid = fakeChildPid;
  fakeChildPoll.kill = () => {};

  const wrapPoll = companion.runCompanion({
    runTarget: 'agy',
    runArgs: ['--model', 'gemini-4-carbon-high'],
    cwd: missingCwd,
    stateDir,
    agCliDir,
    agDir,
    interval: 60000,
    noProcessExit: true,
    forceInteractive: true,
    stdout: mockStdoutPoll,
    _spawn: () => fakeChildPoll
  });

  try {
    wrapPoll.tick();
    const boundAfterTick = companion.getProcessSessionBinding(fakeChildPid, { stateDir });
    assert.ok(boundAfterTick);
    assert.equal(boundAfterTick.sessionId, activeSessionId);
    assert.equal(
      companion.normalizeWorkspacePathForPlatform(boundAfterTick.cwd),
      companion.normalizeWorkspacePathForPlatform(resolvedSafeCwd)
    );
  } finally {
    wrapPoll.stop();
  }
});

test('R35-02: normalizeWorkspacePathForPlatform 优先通过 fs.realpathSync.native 消解软链接与 Windows Junction 并平滑回退 path.resolve', (t) => {
  const root = createTempSandbox('acv-r35-realpath-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const realTarget = path.join(root, 'real-project-target');
  const linkWorkspace = path.join(root, 'linked-project-alias');
  fs.mkdirSync(realTarget, { recursive: true });
  fs.symlinkSync(realTarget, linkWorkspace, process.platform === 'win32' ? 'junction' : 'dir');

  const normReal = companion.normalizeWorkspacePathForPlatform(realTarget);
  const normLink = companion.normalizeWorkspacePathForPlatform(linkWorkspace);
  assert.equal(normLink, normReal);

  const now = Date.now();
  const matched = companion.resolveSessionForCwd(
    {
      sessions: [
        {
          sessionId: 'ffffffff-7777-4777-8777-777777777777',
          cwd: realTarget,
          status: 'active',
          lastActiveMs: now
        }
      ]
    },
    linkWorkspace,
    { startTime: now, mode: 'wrapper' }
  );
  assert.ok(matched);
  assert.equal(matched.sessionId, 'ffffffff-7777-4777-8777-777777777777');

  let nativeCalled = 0;
  const customNativeFs = {
    existsSync: () => true,
    realpathSync: Object.assign(
      () => {
        throw new Error('non-native should not be called first');
      },
      {
        native: () => {
          nativeCalled += 1;
          return process.platform === 'win32' ? 'C:\\Resolved\\NativeRepo' : '/resolved/native-repo';
        }
      }
    )
  };
  const customNorm = companion.normalizeWorkspacePathForPlatform(realTarget, process.platform, { _fs: customNativeFs });
  assert.equal(nativeCalled, 1);
  assert.equal(
    customNorm,
    process.platform === 'win32' ? 'c:\\resolved\\nativerepo' : '/resolved/native-repo'
  );

  const throwingNativeFs = {
    existsSync: () => true,
    realpathSync: Object.assign(
      () => { throw new Error('EACCES'); },
      { native: () => { throw new Error('EACCES'); } }
    )
  };
  const missingPath = path.join(root, 'not-created-yet', '..', 'fallback-dir');
  const fallbackOnThrow = companion.normalizeWorkspacePathForPlatform(missingPath, process.platform, { _fs: throwingNativeFs });
  const expectedResolved = (process.platform === 'win32' || process.platform === 'darwin')
    ? path.resolve(missingPath).toLowerCase()
    : path.resolve(missingPath);
  assert.equal(fallbackOnThrow, expectedResolved);
});

test('R35-02: readProcessRegistry 在 JSON 解析异常 catch 分支立即清除 registryFileCache 脏缓存', (t) => {
  const root = createTempSandbox('acv-r35-reg-cache-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const stateDir = path.join(root, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const regFile = path.join(stateDir, '.cli-process-sessions.json');

  const validContent = JSON.stringify({
    [String(process.pid)]: {
      pid: process.pid,
      sessionId: '12345678-1234-4234-8234-1234567890ab',
      cwd: root,
      updatedAt: Date.now()
    }
  });
  fs.writeFileSync(regFile, validContent, 'utf8');
  const fixedTime = new Date(2026, 5, 15, 12, 0, 0);
  fs.utimesSync(regFile, fixedTime, fixedTime);

  const warmRead = companion.readProcessRegistry(stateDir);
  assert.equal(warmRead[String(process.pid)]?.sessionId, '12345678-1234-4234-8234-1234567890ab');

  const corruptSameSize = '{' + 'x'.repeat(Buffer.byteLength(validContent, 'utf8') - 1);
  assert.equal(Buffer.byteLength(corruptSameSize, 'utf8'), Buffer.byteLength(validContent, 'utf8'));
  fs.writeFileSync(regFile, corruptSameSize, 'utf8');
  fs.utimesSync(regFile, fixedTime, fixedTime);

  const bypassReadOnCorrupt = companion.readProcessRegistry(stateDir, { bypassCache: true });
  assert.deepEqual(bypassReadOnCorrupt, {});

  const cachedReadAfterCorrupt = companion.readProcessRegistry(stateDir);
  assert.deepEqual(cachedReadAfterCorrupt, {});
});
