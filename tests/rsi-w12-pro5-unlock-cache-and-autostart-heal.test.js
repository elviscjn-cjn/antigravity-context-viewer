'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const autostart = require('../lib/meter-quota-autostart');
const unlock = require('../lib/meter-context-unlock');

const ACCOUNT_A = 'acct_0123456789abcdef';
const ACCOUNT_B = 'acct_fedcba9876543210';
const MAIN_POOL = 'shared_gemini_main';
const HELIUM_POOL = 'shared_gemini_helium';
const NOW = Date.UTC(2026, 11, 25, 4, 0, 0);

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildPeBuffer({
  size = 4096,
  peOff = 0x80,
  machine = 0x8664,
  nsec = 1,
  optSize = 0xf0,
  optMagic = 0x020b,
  imageBase = 0x140000000n,
  sizeOfImage = 0x10000,
  textName = '.text\0\0\0',
  textVaddr = 0x1000,
  textRawSize = 0x800,
  textRawPtr = 0x200
} = {}) {
  const buf = Buffer.alloc(size, 0);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  if (size >= 0x40) buf.writeUInt32LE(peOff >>> 0, 0x3c);
  if (peOff + 24 <= size) {
    buf.write('PE\0\0', peOff, 'ascii');
    buf.writeUInt16LE(machine & 0xffff, peOff + 4);
    buf.writeUInt16LE(nsec & 0xffff, peOff + 6);
    buf.writeUInt32LE(0x69430001, peOff + 8);
    buf.writeUInt16LE(optSize & 0xffff, peOff + 20);
  }
  const opt = peOff + 24;
  if (opt + 60 <= size) {
    buf.writeUInt16LE(optMagic & 0xffff, opt);
    buf.writeBigUInt64LE(imageBase, opt + 24);
    buf.writeUInt32LE(sizeOfImage >>> 0, opt + 56);
  }
  const sect = opt + optSize;
  if (sect + 40 <= size) {
    buf.write(textName, sect, 'ascii');
    buf.writeUInt32LE(textRawSize >>> 0, sect + 8);
    buf.writeUInt32LE(textVaddr >>> 0, sect + 12);
    buf.writeUInt32LE(textRawSize >>> 0, sect + 16);
    buf.writeUInt32LE(textRawPtr >>> 0, sect + 20);
  }
  return buf;
}

test('R12-10: createStateStore heals partial corrupt state, quarantines bad file, and preserves 401/403/429 blocks and orphan ids', (t) => {
  const dir = makeTmpDir('rsi-w12-pro5-heal-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, autostart.QUOTA_AUTOSTART_STATE_FILE);

  const rawCorrupt = {
    schemaVersion: 1,
    futureMeta: { rollout: '2.43.1' },
    blocks: {
      [ACCOUNT_A]: { untilMs: NOW + 6 * 3600000, reason: 'http_429', retryAfter: 3600 },
      [ACCOUNT_B]: { untilMs: NOW + 3 * 3600000, reason: 'http_401' },
      acct_bad_scope: { untilMs: NOW + 1000, reason: 'http_403' },
      acct_1111222233334444: { untilMs: 'broken', reason: 'http_429' }
    },
    windows: {
      [`${ACCOUNT_A}/${MAIN_POOL}/weekly`]: { untilMs: NOW + 1800000, attempts: 1, reason: 'verified' },
      [`${ACCOUNT_A}/${MAIN_POOL}/5h`]: { broken: true }
    },
    orphans: [
      { id: 'probe-keep-1', scope: ACCOUNT_A, key: `${ACCOUNT_A}/${MAIN_POOL}/weekly`, atMs: NOW - 1000 },
      { id: 'bad-orphan-missing-fields' }
    ],
    audit: [
      { atMs: NOW - 500, account: '…cdef', poolKey: MAIN_POOL, windowKey: 'weekly', modelId: 'MODEL_PLACEHOLDER_M558', durationMs: 1200, result: 'verified', verified: true },
      { account: 'leak@example.invalid', bad: true }
    ],
    probeIds: [
      { id: 'probe-keep-1', atMs: NOW - 1000 },
      { id: 'probe-strip-extra', atMs: NOW - 900, extra: 'future' },
      { id: 'bad@email.invalid', atMs: NOW }
    ]
  };
  fs.writeFileSync(stateFile, JSON.stringify(rawCorrupt), 'utf8');

  const store = autostart.createStateStore(dir);
  const healed = store.read();

  assert.equal(healed.blocks[ACCOUNT_A]?.reason, 'http_429');
  assert.equal(healed.blocks[ACCOUNT_B]?.reason, 'http_401');
  assert.equal(Object.keys(healed.blocks).length, 2);
  assert.equal(healed.orphans.length, 1);
  assert.equal(healed.orphans[0].id, 'probe-keep-1');
  assert.equal(Object.keys(healed.windows).length, 1);
  assert.equal(healed.audit.length, 1);
  assert.deepEqual(healed.probeIds.map((p) => p.id), ['probe-keep-1', 'probe-strip-extra']);
  assert.deepEqual(healed.futureMeta, { rollout: '2.43.1' });

  const backups = fs.readdirSync(dir).filter((f) => f.includes('.corrupt.') && f.endsWith('.json'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), JSON.stringify(rawCorrupt));

  const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(persisted.blocks[ACCOUNT_A]?.reason, 'http_429');
  assert.equal(persisted.orphans[0]?.id, 'probe-keep-1');

  const ctrl = autostart.createQuotaAutoStartController({
    stateDir: dir,
    loadConfig: () => ({ weeklyEnabled: true, enabledPools: [MAIN_POOL] }),
    nowFn: () => NOW
  });
  const status = ctrl.getStatus(ACCOUNT_A);
  assert.equal(status.ok, true);
  assert.equal(ctrl.isBlocked(ACCOUNT_A), true);
  assert.equal(status.pendingCleanup, 1);
});

test('R12-10: createStateStore supports extension fields, shared_gemini_helium, future schema heal, and quarantines truncated JSON without permanent lockout', (t) => {
  const dir = makeTmpDir('rsi-w12-pro5-ext-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, autostart.QUOTA_AUTOSTART_STATE_FILE);

  const futureState = {
    schemaVersion: 1,
    hostVersion: '2.43.1',
    blocks: {
      [ACCOUNT_A]: { untilMs: NOW + 60000, reason: 'http_403', region: 'us' }
    },
    windows: {
      [`${ACCOUNT_A}/${HELIUM_POOL}/weekly`]: {
        untilMs: NOW + 60000, attempts: 1, reason: 'future_ok_reason', thinkingLevel: 'LOW'
      }
    },
    orphans: [
      { id: 'helium-probe-1', scope: ACCOUNT_A, key: `${ACCOUNT_A}/${HELIUM_POOL}/weekly`, atMs: NOW, extraTag: 'v2' }
    ],
    audit: Array.from({ length: 35 }, (_, idx) => ({
      atMs: NOW - idx * 1000,
      account: '…cdef',
      poolKey: HELIUM_POOL,
      windowKey: 'weekly',
      modelId: 'MODEL_PLACEHOLDER_M558',
      durationMs: 500,
      result: 'future_ok_reason',
      verified: true
    })),
    probeIds: [{ id: 'helium-probe-1', atMs: NOW }]
  };
  fs.writeFileSync(stateFile, JSON.stringify(futureState), 'utf8');

  const store = autostart.createStateStore(dir);
  const loaded = store.read();
  assert.equal(loaded.schemaVersion, 1);
  assert.equal(loaded.hostVersion, '2.43.1');
  assert.equal(loaded.blocks[ACCOUNT_A].reason, 'http_403');
  assert.equal(loaded.orphans[0].id, 'helium-probe-1');
  assert.equal(loaded.audit.length, 30);
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.corrupt.')).length, 0);

  fs.writeFileSync(stateFile, JSON.stringify({ ...futureState, schemaVersion: 2 }), 'utf8');
  const migrated = store.read();
  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.blocks[ACCOUNT_A].reason, 'http_403');
  assert.equal(migrated.orphans[0].id, 'helium-probe-1');
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.corrupt.')).length, 1);

  fs.writeFileSync(stateFile, '{"broken": [', 'utf8');
  assert.throws(() => store.read(), /state_corrupted_quarantined/);
  const corruptBackups = fs.readdirSync(dir).filter((f) => f.includes('.corrupt.'));
  assert.equal(corruptBackups.length, 2);

  const recovered = store.read();
  assert.equal(recovered.schemaVersion, 1);
  assert.deepEqual(recovered.blocks, {});

  fs.writeFileSync(stateFile, '{bad-json', 'utf8');
  const healingStore = autostart.createStateStore(dir, { healOnCorrupt: true });
  const autoHealed = healingStore.read();
  assert.equal(autoHealed.schemaVersion, 1);
  assert.deepEqual(autoHealed.orphans, []);
});

test('R12-10: invokeTrigger safely forwards sanitized thinkingHint according to host support without breaking protocol contract', async () => {
  const captured = [];
  const makeCall = () => async (method, body) => {
    if (method === 'CreateConversation') {
      captured.push(body);
      return { conversation: { id: 'probe-th-1', annotations: { title: autostart.QUOTA_AUTOSTART_TITLE, tags: [autostart.QUOTA_AUTOSTART_TAG] }, state: { runState: 1 } } };
    }
    if (method === 'GetConversation') {
      return { conversation: { id: 'probe-th-1', annotations: { title: autostart.QUOTA_AUTOSTART_TITLE, tags: [autostart.QUOTA_AUTOSTART_TAG] }, state: { runState: 1 } } };
    }
    return {};
  };

  let clock = 0;
  const channel = autostart.createConversationChannel({
    call: makeCall(),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; }
  });

  await channel.invokeTrigger({ modelId: 'MODEL_PLACEHOLDER_M558', thinkingHint: { thinkingLevel: 'low', injected: 'x' } });
  assert.deepEqual(captured[0], {
    title: autostart.QUOTA_AUTOSTART_TITLE,
    model: 'MODEL_PLACEHOLDER_M558',
    tags: [autostart.QUOTA_AUTOSTART_TAG],
    prompt: [{ text: '只回复ok' }],
    thinkingLevel: 'LOW'
  });

  await channel.invokeTrigger({ modelId: 'gemini-4-flash', thinkingHint: { thinkingBudget: 0 } });
  assert.deepEqual(captured[1], {
    title: autostart.QUOTA_AUTOSTART_TITLE,
    model: 'gemini-4-flash',
    tags: [autostart.QUOTA_AUTOSTART_TAG],
    prompt: [{ text: '只回复ok' }],
    thinkingBudget: 0
  });

  await channel.invokeTrigger({ modelId: 'gemini-4-flash', thinkingHint: { thinkingLevel: 'HIGH', thinkingBudget: 4096, prompt: 'override' } });
  assert.deepEqual(Object.keys(captured[2]).sort(), ['model', 'prompt', 'tags', 'title']);

  const unsupportedChannel = autostart.createConversationChannel({
    call: makeCall(),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    supportsThinkingHint: false
  });
  await unsupportedChannel.invokeTrigger({ modelId: 'MODEL_PLACEHOLDER_M558', thinkingHint: { thinkingLevel: 'MINIMAL' } });
  assert.deepEqual(Object.keys(captured[3]).sort(), ['model', 'prompt', 'tags', 'title']);
});

test('R12-10: familyRank and effort handle shared_gemini_helium and 2.43.1 m556-m559 lowest tier ranking', () => {
  const m556 = { modelId: 'MODEL_PLACEHOLDER_M556' };
  const m557 = { modelId: 'MODEL_PLACEHOLDER_M557' };
  const m558 = { modelId: 'MODEL_PLACEHOLDER_M558' };
  const m559 = { modelId: 'MODEL_PLACEHOLDER_M559' };
  const neonMin = { modelId: 'gemini-4-neon-minimal', label: 'Gemini Neon (Minimal)' };
  const sonnet = { modelId: 'claude-sonnet-5', label: 'Claude Sonnet' };

  const pickedMainAll = autostart.selectMinimalModelForPool([m559, m556, m557, m558, neonMin], MAIN_POOL);
  assert.equal(pickedMainAll?.modelId, 'MODEL_PLACEHOLDER_M558');
  assert.deepEqual(pickedMainAll?.thinkingHint, { thinkingLevel: 'LOW' });

  const pickedMainNoLow = autostart.selectMinimalModelForPool([m559, m556, m557, neonMin], MAIN_POOL);
  assert.equal(pickedMainNoLow?.modelId, 'MODEL_PLACEHOLDER_M557');

  const pickedMainHighVsXHigh = autostart.selectMinimalModelForPool([m559, m556], MAIN_POOL);
  assert.equal(pickedMainHighVsXHigh?.modelId, 'MODEL_PLACEHOLDER_M556');

  const pickedHeliumPool = autostart.selectMinimalModelForPool([sonnet, neonMin, m559, m556, m557, m558], HELIUM_POOL);
  assert.equal(pickedHeliumPool?.modelId, 'MODEL_PLACEHOLDER_M558');
  assert.deepEqual(pickedHeliumPool?.thinkingHint, { thinkingLevel: 'LOW' });

  const pickedHeliumNamed = autostart.selectMinimalModelForPool([
    { modelId: 'gemini-helium-xhigh' },
    { modelId: 'gemini-helium-high' },
    { modelId: 'gemini-helium-medium' },
    { modelId: 'gemini-helium-low' }
  ], HELIUM_POOL);
  assert.equal(pickedHeliumNamed?.modelId, 'gemini-helium-low');
  assert.deepEqual(pickedHeliumNamed?.thinkingHint, { thinkingLevel: 'LOW' });

  assert.equal(autostart.selectMinimalModelForPool([sonnet, neonMin], HELIUM_POOL), null);
});

test('R12-09: process probe cache is bucketed by normalized targetPath and bounded without PID bleed across language_server and agy', async () => {
  unlock.invalidateUnlockCache();
  let clock = 10000;
  let execCalls = 0;

  const lsPath = path.resolve(os.tmpdir(), 'ag-proc-test', 'language_server_windows_x64.exe');
  const agyPath = path.resolve(os.tmpdir(), 'ag-proc-test', 'agy.exe');

  const mockExecFile = (_cmd, args, _opts, cb) => {
    execCalls += 1;
    const script = String(args?.[3] || '');
    const out = script.includes("'agy'")
      ? JSON.stringify([{ Id: 2222, Path: agyPath, StartTimeMs: 9000 }])
      : JSON.stringify([{ Id: 1111, Path: lsPath, StartTimeMs: 8000 }]);
    setTimeout(() => cb(null, out), 5);
  };
  const mockLock = (p) => path.resolve(p).toLowerCase() === lsPath.toLowerCase();

  const opts = {
    platform: 'win32',
    _nowFn: () => clock,
    _execFile: mockExecFile,
    _checkFileWriteLock: mockLock
  };

  const [lsInfo, agyInfo] = await Promise.all([
    unlock.getRunningLanguageServerInfoAsync(lsPath, false, opts),
    unlock.getRunningLanguageServerInfoAsync(agyPath, false, opts)
  ]);

  assert.equal(lsInfo.pid, 1111);
  assert.equal(lsInfo.locked, true);
  assert.equal(agyInfo.pid, 2222);
  assert.equal(agyInfo.locked, false);
  assert.equal(execCalls, 2);

  const agySync = unlock.getRunningLanguageServerInfo(agyPath, false, opts);
  const lsSync = unlock.getRunningLanguageServerInfo(lsPath, false, opts);
  assert.equal(agySync.pid, 2222);
  assert.equal(lsSync.pid, 1111);

  const agyCasePath = agyPath.toUpperCase();
  const agyCaseHit = await unlock.getRunningLanguageServerInfoAsync(agyCasePath, false, opts);
  assert.equal(agyCaseHit.pid, 2222);
  if (process.platform !== 'linux') {
    assert.equal(execCalls, 2);
  }

  const uncachedPath = path.resolve(os.tmpdir(), 'ag-proc-test', 'other_cli.exe');
  const uncachedSync = unlock.getRunningLanguageServerInfo(uncachedPath, false, opts);
  assert.equal(uncachedSync.pid, null);
  assert.deepEqual(uncachedSync.pids, []);
  assert.equal(uncachedSync.isSyncFallback, true);

  for (let i = 0; i < 40; i++) {
    const p = path.resolve(os.tmpdir(), 'ag-proc-bound', `bin_${i}.exe`);
    await unlock.getRunningLanguageServerInfoAsync(p, true, {
      ...opts,
      _execFile: (_c, _a, _o, cb) => cb(null, '[]'),
      _checkFileWriteLock: () => false
    });
  }
  assert.ok(unlock.getUnlockCacheStats().procEntries <= 32);

  unlock.invalidateUnlockCache();
  assert.equal(unlock.getUnlockCacheStats().procEntries, 0);
});

test('R12-09: findTextSection enforces PE32+ (0x20b) magic and strict Buffer bounds across PE and ELF', () => {
  const validPe = buildPeBuffer({ optMagic: 0x020b });
  const parsed = unlock.findTextSection(validPe);
  assert.equal(parsed.format, 'PE');
  assert.equal(parsed.arch, 'x86-64');
  assert.equal(parsed.textOff, 0x200);
  assert.equal(parsed.textSize, 0x800);

  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optMagic: 0x010b })), /0x20b|魔数/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optMagic: 0x0107 })), /0x20b|魔数/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optMagic: 0xdead })), /0x20b|魔数/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optMagic: 0x0000, imageBase: 0n })), /0x20b|魔数/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ peOff: 0xfff0 })), /越界|截断/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optSize: 32 })), /可选头/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ optSize: 0x2000 })), /可选头/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ nsec: 500 })), /节表|截断/);
  assert.throws(() => unlock.findTextSection(buildPeBuffer({ textRawPtr: 0x900, textRawSize: 0x900 })), /超出文件边界/);

  const truncatedElf = Buffer.alloc(64, 0);
  truncatedElf.write('\x7fELF', 0, 'ascii');
  truncatedElf[4] = 2;
  truncatedElf[5] = 1;
  truncatedElf.writeUInt16LE(0x3e, 18);
  truncatedElf.writeBigUInt64LE(0x1000n, 40);
  truncatedElf.writeUInt16LE(64, 58);
  truncatedElf.writeUInt16LE(10, 60);
  truncatedElf.writeUInt16LE(1, 62);
  assert.throws(() => unlock.findTextSection(truncatedElf), /越界|截断/);
});

test('R12-09: buildFunctions guards negative nameoff, out-of-bounds records, and invalid pclntab offsets without RangeError', () => {
  const buf = Buffer.alloc(0x8000, 0);
  const pcBase = 0x1000;
  const fnNameOff = 0x100;
  const pclnOff = 0x400;

  buf.writeUInt32LE(0xfffffff1, pcBase);
  buf[pcBase + 6] = 1;
  buf[pcBase + 7] = 8;
  buf.writeBigUInt64LE(1002n, pcBase + 8);
  buf.writeBigUInt64LE(BigInt(fnNameOff), pcBase + 32);
  buf.writeBigUInt64LE(BigInt(pclnOff), pcBase + 64);

  const validName = 'google3/third_party/jetski/cortex/utils/utils.GetCheckpointConfig\0';
  buf.write(validName, pcBase + fnNameOff, 'ascii');

  const recBase = 1005 * 8;
  buf.writeUInt32LE(0x100, pcBase + pclnOff + 0);
  buf.writeUInt32LE(0x00ffffff, pcBase + pclnOff + 4);

  buf.writeUInt32LE(0x200, pcBase + pclnOff + 8);
  buf.writeUInt32LE(recBase, pcBase + pclnOff + 12);
  buf.writeInt32LE(-4096, pcBase + pclnOff + recBase + 4);

  buf.writeUInt32LE(0x300, pcBase + pclnOff + 16);
  buf.writeUInt32LE(recBase + 16, pcBase + pclnOff + 20);
  buf.writeInt32LE(0x100000, pcBase + pclnOff + recBase + 16 + 4);

  buf.writeUInt32LE(0x400, pcBase + pclnOff + 24);
  buf.writeUInt32LE(recBase + 32, pcBase + pclnOff + 28);
  buf.writeInt32LE(0, pcBase + pclnOff + recBase + 32 + 4);
  buf.writeUInt32LE(0x520, pcBase + pclnOff + 32);

  const res = unlock.buildFunctions(buf);
  assert.ok(res.funcs['utils.GetCheckpointConfig']);
  assert.equal(res.funcs['utils.GetCheckpointConfig'].entryoff, 0x400);
  assert.equal(res.funcs['utils.GetCheckpointConfig'].size, 0x120);

  const badOffsets = Buffer.alloc(256, 0);
  badOffsets.writeUInt32LE(0xfffffff1, 0);
  badOffsets[6] = 1;
  badOffsets[7] = 8;
  badOffsets.writeBigUInt64LE(1002n, 8);
  badOffsets.writeBigUInt64LE(0xffffffffn, 32);
  badOffsets.writeBigUInt64LE(0xffffffffn, 64);
  assert.throws(() => unlock.buildFunctions(badOffsets), /符号表|越界/);
});

test('R12-09: syncExternalContextConfigs uses randomized atomicWriteJsonFileSync with EBUSY retry and temp cleanup', (t) => {
  const homeDir = makeTmpDir('rsi-w12-pro5-sync-');
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }));

  const cliSettingsDir = path.join(homeDir, '.gemini', 'antigravity-cli');
  fs.mkdirSync(cliSettingsDir, { recursive: true });
  fs.writeFileSync(path.join(cliSettingsDir, 'settings.json'), JSON.stringify({ theme: 'dark' }), 'utf8');

  const tmpPathsSeen = [];
  let ebusyCount = 0;
  const synced = unlock.syncExternalContextConfigs('fixed', 512000, {
    homeDir,
    syncConfigFiles: true,
    _atomicWriteOpts: {
      sleepSync: () => {},
      renameSync: (from, to) => {
        tmpPathsSeen.push(path.basename(from));
        if (ebusyCount < 2) {
          ebusyCount += 1;
          const err = new Error('busy');
          err.code = ebusyCount === 1 ? 'EBUSY' : 'EPERM';
          throw err;
        }
        fs.renameSync(from, to);
      }
    }
  });

  assert.equal(synced.length, 3);
  assert.ok(tmpPathsSeen.length >= 5);
  for (const name of tmpPathsSeen) {
    assert.match(name, /^\..+\.\d+\.[0-9a-f]{12}\.tmp$/);
    assert.ok(!name.endsWith(`.tmp-${process.pid}`));
  }

  const cfg = JSON.parse(fs.readFileSync(path.join(homeDir, '.gemini', 'config', 'config.json'), 'utf8'));
  const settings = JSON.parse(fs.readFileSync(path.join(cliSettingsDir, 'settings.json'), 'utf8'));
  const modeBridge = JSON.parse(fs.readFileSync(path.join(homeDir, '.gemini', 'antigravity', 'context-mode.json'), 'utf8'));
  assert.equal(cfg.contextWindow, '512K');
  assert.equal(settings.contextWindow, '512K');
  assert.equal(settings.theme, 'dark');
  assert.equal(modeBridge.effectiveMode, 'fixed');
  assert.equal(modeBridge.limitTokens, 512000);

  const failSynced = unlock.syncExternalContextConfigs('fixed', 900000, {
    homeDir,
    syncConfigFiles: true,
    _atomicWriteOpts: {
      maxRetries: 1,
      sleepSync: () => {},
      renameSync: () => {
        const err = new Error('locked');
        err.code = 'EBUSY';
        throw err;
      }
    }
  });
  assert.deepEqual(failSynced, []);
  for (const checkDir of [
    path.join(homeDir, '.gemini', 'config'),
    cliSettingsDir,
    path.join(homeDir, '.gemini', 'antigravity')
  ]) {
    const leftovers = fs.readdirSync(checkDir).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  }
});
