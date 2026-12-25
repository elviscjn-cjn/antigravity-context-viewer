'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const enhance = require('../lib/meter-enhance');
const macUtils = require('../lib/macos-binary-utils');
const cliMonitor = require('../lib/meter-cli-monitor');
const launcherConfig = require('../lib/launcher-config');
const autostart = require('../lib/autostart');
const autoGuard = require('../autoguard/auto_guard_hook');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

function createSyntheticPeBuffer(optMagic = 0x20b) {
  const buf = Buffer.alloc(512, 0);
  buf.write('MZ', 0, 'ascii');
  const peOffset = 0x80;
  buf.writeUInt32LE(peOffset, 0x3c);
  buf.write('PE\x00\x00', peOffset, 'ascii');
  buf.writeUInt16LE(0x8664, peOffset + 4);
  buf.writeUInt16LE(1, peOffset + 6);
  buf.writeUInt32LE(0x66000001, peOffset + 8);
  buf.writeUInt16LE(0xf0, peOffset + 20);
  const optStart = peOffset + 24;
  buf.writeUInt16LE(optMagic, optStart);
  buf.writeBigUInt64LE(0x140000000n, optStart + 24);
  buf.writeUInt32LE(0x2000, optStart + 56);
  return buf;
}

test('R13-01: parsePeEmbedTemplates enforces PE32+ (0x20b) optional header magic', () => {
  const pe32Buf = createSyntheticPeBuffer(0x10b);
  assert.throws(
    () => enhance.parsePeEmbedTemplates(pe32Buf),
    /0x20b|PE32\+/
  );

  const pe32PlusBuf = createSyntheticPeBuffer(0x20b);
  assert.throws(
    () => enhance.parsePeEmbedTemplates(pe32PlusBuf),
    /identity\.tmpl/
  );
});

test('R13-01: worker consumes messages in FIFO order without mutating worker process.env and trips circuit breaker on repeated timeouts', async (t) => {
  enhance._resetEnhanceWorkerStateForTest();
  t.after(() => enhance._resetEnhanceWorkerStateForTest());

  const originalLocalAppData = process.env.LOCALAPPDATA;
  const finishOrder = [];
  const p1 = enhance._runEnhanceWorkerTaskForTest('__testDelay', { delayMs: 80, tag: 'first' }).then((res) => {
    finishOrder.push('first');
    return res;
  });
  process.env.LOCALAPPDATA = path.join(os.tmpdir(), 'ag-r13-env-snapshot-second');
  const p2 = enhance._runEnhanceWorkerTaskForTest('__testDelay', { delayMs: 10, tag: 'second' }).then((res) => {
    finishOrder.push('second');
    return res;
  });
  if (originalLocalAppData === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = originalLocalAppData;

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1?._workerHandled, true);
  assert.equal(r2?._workerHandled, true);
  assert.deepEqual(finishOrder, ['first', 'second']);
  assert.equal(r2.result.envLocalAppData, path.join(os.tmpdir(), 'ag-r13-env-snapshot-second'));
  assert.notEqual(r2.result.processEnvLocalAppData, path.join(os.tmpdir(), 'ag-r13-env-snapshot-second'));

  enhance._resetEnhanceWorkerStateForTest({ timeoutMs: 40, maxConsecutiveFailures: 2 });
  const t1 = await enhance._runEnhanceWorkerTaskForTest('__testDelay', { delayMs: 250, tag: 'timeout-1' });
  assert.equal(t1, null);
  const st1 = enhance._getEnhanceWorkerStateForTest();
  assert.equal(st1.consecutiveFailures, 1);
  assert.equal(st1.disabled, false);

  const t2 = await enhance._runEnhanceWorkerTaskForTest('__testDelay', { delayMs: 250, tag: 'timeout-2' });
  assert.equal(t2, null);
  const st2 = enhance._getEnhanceWorkerStateForTest();
  assert.equal(st2.consecutiveFailures, 2);
  assert.equal(st2.disabled, true);
});

test('R13-01: lsProcCache isolates cache keys by target path set independently of order', () => {
  const keyA1 = enhance._buildLsProcCacheKeyForTest([
    { path: path.join(os.tmpdir(), 'ag-a', 'language_server.exe') },
    { path: path.join(os.tmpdir(), 'ag-a', 'agy.exe') }
  ]);
  const keyA2 = enhance._buildLsProcCacheKeyForTest([
    { path: path.join(os.tmpdir(), 'ag-a', 'agy.exe') },
    { path: path.join(os.tmpdir(), 'ag-a', 'language_server.exe') }
  ]);
  const keyB = enhance._buildLsProcCacheKeyForTest([
    { path: path.join(os.tmpdir(), 'ag-b', 'language_server.exe') }
  ]);
  assert.equal(keyA1, keyA2);
  assert.notEqual(keyA1, keyB);
});

test('R13-02: extractMachOEntitlementsXmlAsync caches by mtime+size and resign creates exclusive 0600 random plist', async (t) => {
  const dir = makeTempDir(t, 'ag-r13-mac-');
  macUtils.clearMacBinaryCaches();
  t.after(() => macUtils.clearMacBinaryCaches());

  const binPath = path.join(dir, 'language_server');
  fs.writeFileSync(binPath, Buffer.from('macho-payload-v1'));

  const sampleXml = '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>';
  let asyncExecCalls = 0;
  const mockExecFile = (cmd, args, opts, cb) => {
    asyncExecCalls += 1;
    cb(null, sampleXml, '');
  };

  const first = await macUtils.extractMachOEntitlementsXmlAsync(binPath, { _execFile: mockExecFile });
  const second = await macUtils.extractMachOEntitlementsXmlAsync(binPath, { _execFile: mockExecFile });
  assert.equal(first, sampleXml);
  assert.equal(second, sampleXml);
  assert.equal(asyncExecCalls, 1);

  fs.writeFileSync(binPath, Buffer.from('macho-payload-v2-longer'));
  const third = await macUtils.extractMachOEntitlementsXmlAsync(binPath, { _execFile: mockExecFile });
  assert.equal(third, sampleXml);
  assert.equal(asyncExecCalls, 2);

  let observedEntPath = null;
  let observedEntMode = null;
  const resignExecAsync = (cmd, args, opts, cb) => {
    if (args[0] === '-d') return cb(null, sampleXml, '');
    const entIdx = args.indexOf('--entitlements');
    if (entIdx !== -1) {
      observedEntPath = args[entIdx + 1];
      const st = fs.statSync(observedEntPath);
      observedEntMode = st.mode & 0o777;
    }
    cb(null, '', '');
  };

  const resignRes = await macUtils.resignMachOFileAsync(binPath, binPath, {
    _execFile: resignExecAsync,
    noCache: true
  });
  assert.equal(resignRes.ok, true);
  assert.equal(resignRes.entitlementsPreserved, true);
  assert.ok(observedEntPath && /ag-ent-\d+-[0-9a-f]{24}\.plist$/.test(path.basename(observedEntPath)));
  assert.equal(fs.existsSync(observedEntPath), false);
  if (process.platform !== 'win32') {
    assert.equal(observedEntMode, 0o600);
  }
});

test('R13-03: CLI_PLACEHOLDER_MODEL_ALIASES resolves 2.43.1 Helium m556-m559, Neon m516-m519 and m35 budgets', (t) => {
  const dir = makeTempDir(t, 'ag-r13-cli-alias-');
  const stateDir = path.join(dir, 'state');
  const agDir = path.join(dir, 'ag');
  const agCliDir = path.join(dir, 'ag-cli');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });

  for (const id of ['model_placeholder_m556', 'model_placeholder_m557', 'model_placeholder_m558', 'model_placeholder_m559']) {
    assert.equal(cliMonitor.CLI_PLACEHOLDER_MODEL_ALIASES[id], 'gemini-helium');
    const budget = cliMonitor.resolveCliModelContextBudget(id.toUpperCase(), {
      stateDir, agDir, agCliDir, homeDir: dir, includeCliSettings: false
    });
    assert.equal(budget.limitTokens, 1000000);
    assert.equal(budget.budgetSource, 'model_catalog');
  }

  for (const id of ['model_placeholder_m516', 'model_placeholder_m517', 'model_placeholder_m518', 'model_placeholder_m519']) {
    assert.equal(cliMonitor.CLI_PLACEHOLDER_MODEL_ALIASES[id], 'gemini-4-neon');
    const budget = cliMonitor.resolveCliModelContextBudget(id.toUpperCase(), {
      stateDir, agDir, agCliDir, homeDir: dir, includeCliSettings: false
    });
    assert.equal(budget.limitTokens, 1000000);
    assert.equal(budget.budgetSource, 'model_catalog');
  }

  assert.equal(cliMonitor.CLI_PLACEHOLDER_MODEL_ALIASES.model_placeholder_m35, 'claude-sonnet-5-5');
  const m35Budget = cliMonitor.resolveCliModelContextBudget('MODEL_PLACEHOLDER_M35', {
    stateDir, agDir, agCliDir, homeDir: dir, includeCliSettings: false
  });
  assert.equal(m35Budget.limitTokens, 200000);
  assert.equal(m35Budget.budgetSource, 'model_catalog');
});

test('R13-03 & R13-04: parseTranscriptTailSummary handles 0x0A boundary, adaptive 256KB expansion and truncated step preservation', (t) => {
  const dir = makeTempDir(t, 'ag-r13-tail-');
  cliMonitor.clearCliMonitorScanCacheForTest();
  t.after(() => cliMonitor.clearCliMonitorScanCacheForTest());

  const exactBoundaryFile = path.join(dir, 'boundary-0a.jsonl');
  const tailLine = JSON.stringify({
    step_index: 99,
    model: 'MODEL_PLACEHOLDER_M556',
    usage: { inputTokens: 1200, cacheCreationInputTokens: 300, cacheReadTokens: 500, outputTokens: 200 }
  }) + '\n';
  const tailBytes = Buffer.byteLength(tailLine, 'utf8');
  const padNeeded = 65536 - tailBytes;
  const prefixLine = JSON.stringify({ step_index: 1, pad: 'a'.repeat(Math.max(16, padNeeded - 30)) }) + '\n';
  const filler = ' '.repeat(Math.max(0, 65536 - tailBytes - 1)) + '\n';
  fs.writeFileSync(exactBoundaryFile, Buffer.concat([Buffer.from(prefixLine, 'utf8'), Buffer.from(filler, 'utf8'), Buffer.from(tailLine, 'utf8')]));
  const exactRes = cliMonitor.parseTranscriptTailSummary(exactBoundaryFile, { bypassCache: true });
  assert.equal(exactRes.truncated, true);
  assert.equal(exactRes.stepsCount, 0);
  assert.equal(exactRes.lastModel, 'MODEL_PLACEHOLDER_M556');
  assert.equal(exactRes.lastUsage?.totalTokens, 2200);

  const oversizedLineFile = path.join(dir, 'oversized-line.jsonl');
  const leadLine = JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Command Working Directory: ' + dir }) + '\n';
  const paddingRecord = JSON.stringify({ step_index: 1, type: 'TOOL_RESULT', content: 'p'.repeat(180000) }) + '\n';
  const hugeRecord = JSON.stringify({
    step_index: 12,
    model: 'MODEL_PLACEHOLDER_M516',
    payload: 'x'.repeat(110000),
    usage: { inputTokens: 4000, cacheCreationInputTokens: 1000, cacheReadTokens: 5000, outputTokens: 500 }
  }) + '\n';
  fs.writeFileSync(oversizedLineFile, leadLine + paddingRecord + hugeRecord, 'utf8');
  const hugeRes = cliMonitor.parseTranscriptTailSummary(oversizedLineFile, { bypassCache: true });
  assert.equal(hugeRes.truncated, true);
  assert.equal(hugeRes.stepsCount, 0);
  assert.equal(hugeRes.lastModel, 'MODEL_PLACEHOLDER_M516');
  assert.equal(hugeRes.lastUsage?.cacheCreationTokens, 1000);
  assert.equal(hugeRes.lastUsage?.totalTokens, 10500);

  const smallFile = path.join(dir, 'small.jsonl');
  fs.writeFileSync(
    smallFile,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'hi' }),
      JSON.stringify({ step_index: 1, model: 'MODEL_PLACEHOLDER_M556', usage: { inputTokens: 100, outputTokens: 50 } })
    ].join('\n') + '\n',
    'utf8'
  );
  const smallRes = cliMonitor.parseTranscriptTailSummary(smallFile, { bypassCache: true });
  assert.equal(smallRes.truncated, false);
  assert.equal(smallRes.stepsCount, 2);
});

test('R13-04: OSC title sanitization strips control bytes and getLocalDateKeys decrements by calendar days', () => {
  const rawFrame = '[AG CLI abcd1234] model\x07\x1b]2;pwn\x07\x1b[31m\x7f\x9b\x9d-clean\r\nline';
  const cleanTitle = cliMonitor.sanitizeOscTitle(rawFrame);
  assert.equal(/[\x00-\x1f\x7f-\x9f]/.test(cleanTitle), false);

  const payload = cliMonitor.buildCliMonitorOutputPayload(rawFrame, { compact: true }, { isTTY: true });
  const oscEnd = payload.indexOf('\x07');
  assert.ok(oscEnd > 4);
  const oscTitleBody = payload.slice(4, oscEnd);
  assert.equal(/[\x00-\x1f\x7f-\x9f]/.test(oscTitleBody), false);

  const leapKeys = cliMonitor.getLocalDateKeys(new Date(Date.UTC(2024, 2, 2, 1, 0, 0)), 5, { tzOffsetMinutes: 0 });
  assert.deepEqual(
    Array.from(leapKeys).sort(),
    ['2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02']
  );

  const yearRollKeys = cliMonitor.getLocalDateKeys(new Date(Date.UTC(2026, 0, 2, 0, 30, 0)), 4, { tzOffsetMinutes: 480 });
  assert.deepEqual(
    Array.from(yearRollKeys).sort(),
    ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']
  );
});

test('R13-03: getSessionDetail computes latestCw and cacheHitRate accurately with cache write tokens', (t) => {
  const dir = makeTempDir(t, 'ag-r13-detail-');
  const agDir = path.join(dir, 'ag');
  const agCliDir = path.join(dir, 'ag-cli');
  const sidTailOnly = 'r13-detail-cw-tail-only';
  const sidLedger = 'r13-detail-cw-ledger';
  const logsDirTail = path.join(agCliDir, 'brain', sidTailOnly, '.system_generated', 'logs');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(logsDirTail, { recursive: true });

  const transcriptPath = path.join(logsDirTail, 'transcript.jsonl');
  fs.writeFileSync(
    transcriptPath,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'test cache write', created_at: '2026-12-20T10:00:00Z' }),
      JSON.stringify({
        step_index: 1,
        model: 'MODEL_PLACEHOLDER_M556',
        created_at: '2026-12-20T10:00:05Z',
        usage: {
          inputTokens: 10000,
          cacheCreationInputTokens: 30000,
          cacheReadTokens: 60000,
          outputTokens: 2000
        }
      })
    ].join('\n') + '\n',
    'utf8'
  );

  const tailDetail = cliMonitor.getSessionDetail({
    sessionId: sidTailOnly,
    source: 'cli',
    agDir,
    agCliDir,
    stateDir: dir,
    homeDir: dir,
    nowMs: Date.parse('2026-12-20T10:01:00Z'),
    bypassCache: true
  });
  assert.equal(tailDetail.ok, true);
  assert.equal(tailDetail.contextUsedTokens, 102000);
  assert.equal(tailDetail.contextLimitTokens, 1000000);

  fs.writeFileSync(
    path.join(agDir, 'pricing_ledger_v1.json'),
    JSON.stringify({
      version: '1.0.0',
      updatedAt: '2026-12-20T10:05:00Z',
      calls: {
        r13_call_1: {
          callId: 'r13_call_1',
          source: 'cli',
          cascadeId: sidLedger,
          stepIndex: 1,
          model: 'MODEL_PLACEHOLDER_M556',
          inputTokens: 10000,
          cacheCreationInputTokens: 30000,
          cacheReadTokens: 60000,
          outputTokens: 2000,
          timestampMs: Date.parse('2026-12-20T10:05:00Z')
        }
      }
    }),
    'utf8'
  );

  const ledgerDetail = cliMonitor.getSessionDetail({
    sessionId: sidLedger,
    source: 'cli',
    agDir,
    agCliDir,
    stateDir: dir,
    homeDir: dir,
    nowMs: Date.parse('2026-12-20T10:06:00Z'),
    bypassCache: true
  });
  assert.equal(ledgerDetail.ok, true);
  assert.equal(ledgerDetail.sessionCacheCreationTokens, 30000);
  assert.equal(ledgerDetail.contextUsedTokens, 102000);
  assert.equal(ledgerDetail.cacheHitRate, 60);
  assert.equal(ledgerDetail.contextLimitTokens, 1000000);
});

test('R13-05: launcher runner validates cwd, binds error handler, strips stale proxy/managed debug flags and preserves newline join', (t) => {
  const dir = makeTempDir(t, 'ag-r13-launcher-');
  const stateDir = path.join(dir, 'state');
  const binDir = path.join(dir, 'bin');
  const captureOut = path.join(dir, 'captured.json');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });

  const fakeTargetScript = path.join(binDir, 'fake-host.js');
  fs.writeFileSync(
    fakeTargetScript,
    `const fs = require('fs');\nfs.writeFileSync(${JSON.stringify(captureOut)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }), 'utf8');\n`,
    'utf8'
  );

  const files = launcherConfig.ensureWindowsProxyLauncherFiles({
    stateDir,
    execPath: process.execPath,
    cdpMode: 'disable',
    cdpEnabled: false,
    proxySpec: { enabled: false, proxyUrl: '', chromiumBypass: '', envNoProxy: '' },
    _existsSync: () => true
  });

  const runnerSrc = fs.readFileSync(files.runnerPath, 'utf8');
  assert.ok(runnerSrc.split('\n').length > 40);
  assert.match(runnerSrc, /child\.on\("error"/);

  const deadCwd = path.join(dir, 'deleted-working-dir');
  fs.writeFileSync(
    files.recordsPath,
    JSON.stringify({
      sc1: {
        targetPath: process.execPath,
        workingDirectory: deadCwd,
        arguments: `"${fakeTargetScript}" --proxy-server=http://127.0.0.1:7890 --proxy-bypass-list=localhost --remote-debugging-port=0 --user-flag=keep`,
        hadManagedCdp: false
      },
      scMissingExe: {
        targetPath: path.join(dir, 'nonexistent-dir', 'missing-antigravity.exe'),
        workingDirectory: deadCwd,
        arguments: ''
      }
    }, null, 2),
    'utf8'
  );

  const runDirect = spawnSync(
    process.execPath,
    [
      files.runnerPath,
      '--ag-shortcut-id=sc1',
      '--proxy-server=http://127.0.0.1:9999',
      '--proxy-bypass-list=*.local',
      '--remote-debugging-port=0',
      '--remote-debugging-port=9222',
      '--extra-keep=1'
    ],
    { encoding: 'utf8', timeout: 8000, windowsHide: true }
  );
  assert.equal(runDirect.status, 0, runDirect.stderr);

  const deadline = Date.now() + 5000;
  while (!fs.existsSync(captureOut) && Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
  }
  assert.equal(fs.existsSync(captureOut), true);
  const captured = JSON.parse(fs.readFileSync(captureOut, 'utf8'));
  assert.equal(captured.cwd.toLowerCase(), path.dirname(process.execPath).toLowerCase());
  assert.equal(captured.argv.some((a) => /^--proxy-server/i.test(a)), false);
  assert.equal(captured.argv.some((a) => /^--proxy-bypass-list/i.test(a)), false);
  assert.equal(captured.argv.some((a) => /^--remote-debugging-port=0$/i.test(a)), false);
  assert.equal(captured.argv.includes('--remote-debugging-port=9222'), true);
  assert.equal(captured.argv.includes('--user-flag=keep'), true);
  assert.equal(captured.argv.includes('--extra-keep=1'), true);

  const runMissingExe = spawnSync(
    process.execPath,
    [files.runnerPath, '--ag-shortcut-id=scMissingExe'],
    { encoding: 'utf8', timeout: 8000, windowsHide: true }
  );
  assert.equal(runMissingExe.status, 0, runMissingExe.stderr);
});

test('R13-05: autostart escapeXml strips XML 1.0 illegal control characters and writes LaunchAgent plist atomically', async (t) => {
  const dirty = 'ok\x00\x01\x07\x08\x0B\x0C\x1B\x7F\uFFFE\uFFFF\t\n<a&"b\'>';
  const escaped = autostart.escapeXml(dirty);
  assert.equal(escaped, 'ok\t\n&lt;a&amp;&quot;b&apos;&gt;');
  assert.equal(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/.test(escaped), false);

  const homeDir = makeTempDir(t, 'ag-r13-autostart-');
  const res = await autostart.enableAutostart({
    platform: 'darwin',
    homeDir,
    nodePath: '/opt/homebrew/bin/node',
    scriptPath: '/Users/dev/cli\x07\x00.js',
    label: 'com.test.ag\x1b.meter',
    exec: () => ''
  });
  assert.equal(res.ok, true);
  const plistPath = path.join(homeDir, 'Library', 'LaunchAgents', `${autostart.LABEL}.plist`);
  const content = fs.readFileSync(plistPath, 'utf8');
  assert.equal(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/.test(content), false);
  const leftovers = fs.readdirSync(path.dirname(plistPath)).filter((f) => f.includes('.tmp_'));
  assert.deepEqual(leftovers, []);
});

test('R13-06: auto_guard_hook detects symlink/junction workspace escape via realpathSync and writes audit log atomically', (t) => {
  const root = makeTempDir(t, 'ag-r13-guard-');
  const wsDir = path.join(root, 'workspace');
  const outsideDir = path.join(root, 'outside');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const outsideExisting = path.join(outsideDir, 'secret.txt');
  fs.writeFileSync(outsideExisting, 'top-secret', 'utf8');

  const escapeLink = path.join(wsDir, 'escape-link');
  fs.symlinkSync(outsideDir, escapeLink, process.platform === 'win32' ? 'junction' : 'dir');

  const viaLinkExisting = path.join(escapeLink, 'secret.txt');
  const viaLinkNewNested = path.join(escapeLink, 'new-sub', 'fresh.txt');
  const normalInside = path.join(wsDir, 'src', 'app.js');

  assert.equal(autoGuard.isPathInsideWorkspaces(viaLinkExisting, [wsDir], root), false);
  assert.equal(autoGuard.isPathInsideWorkspaces(viaLinkNewNested, [wsDir], root), false);
  assert.equal(autoGuard.isPathInsideWorkspaces(normalInside, [wsDir], root), true);

  const evalExisting = autoGuard.evaluateToolCallPure({
    workspacePaths: [wsDir],
    toolCall: { name: 'write_file', args: { Path: viaLinkExisting } }
  }, { enabled: true, mode: 'smart', protectOutsideWorkspace: true });
  assert.equal(evalExisting.decision, 'force_ask');
  assert.equal(evalExisting.source, 'outside_workspace');

  const evalNewNested = autoGuard.evaluateToolCallPure({
    workspacePaths: [wsDir],
    toolCall: { name: 'edit_file', args: { Path: viaLinkNewNested } }
  }, { enabled: true, mode: 'smart', protectOutsideWorkspace: true });
  assert.equal(evalNewNested.decision, 'force_ask');
  assert.equal(evalNewNested.source, 'outside_workspace');

  const hookRun = spawnSync(
    process.execPath,
    [path.join(__dirname, '..', 'autoguard', 'auto_guard_hook.js')],
    {
      input: JSON.stringify({
        workspacePaths: [wsDir],
        toolCall: { name: 'write_file', args: { Path: viaLinkNewNested } }
      }),
      encoding: 'utf8',
      env: { ...process.env, AG_METER_STATE_DIR: stateDir },
      windowsHide: true
    }
  );
  assert.equal(hookRun.status, 0, hookRun.stderr);
  const decisionPayload = JSON.parse(hookRun.stdout.trim());
  assert.equal(decisionPayload.decision, 'force_ask');

  const auditPath = path.join(stateDir, 'autoguard_audit.json');
  assert.equal(fs.existsSync(auditPath), true);
  const auditEntries = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
  assert.equal(Array.isArray(auditEntries), true);
  assert.equal(auditEntries[0]?.source, 'outside_workspace');
  const tmpFiles = fs.readdirSync(stateDir).filter((f) => f.includes('.tmp_'));
  assert.deepEqual(tmpFiles, []);
});
