'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isolateTestProfile } = require('./isolated-profile');
const { testBridges } = require('./isolated-bridges');
const profile = isolateTestProfile();
const { DEFAULT_CONFIG, loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const {
  VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER: BEGIN,
  VISUAL_EXPLAIN_GEMINI_MD_END_MARKER: END,
  ANTI_SILENCE_NUDGE_GEMINI_BLOCK, CHINESE_WORK_STEPS_GEMINI_BLOCK,
  buildVisualExplainRuleBlock, syncVisualExplainRuleBlock, handleVisualExplainConfig
} = require('../lib/meter-rehydrate');

function fixture(text) {
  const homeDir = fs.mkdtempSync(path.join(profile.homeDir, 'visual-'));
  const stateDir = path.join(homeDir, 'state');
  const geminiMdPath = path.join(homeDir, '.gemini', 'GEMINI.md');
  const configPath = path.join(stateDir, 'modules.json');
  fs.mkdirSync(stateDir);
  if (text !== undefined) {
    fs.mkdirSync(path.dirname(geminiMdPath), { recursive: true });
    fs.writeFileSync(geminiMdPath, text);
  }
  return { homeDir, stateDir, configPath, geminiMdPath, detectPython: async () => false };
}

test('visual guidance is opt-in and only allows boolean enabled with lite or balanced mode', () => {
  const opts = fixture();
  const defaults = { enabled: false, mode: 'lite' };
  assert.deepEqual(DEFAULT_CONFIG.modules.visualExplain, defaults);
  assert.deepEqual(loadModulesConfig(opts).modules.visualExplain, defaults);
  for (const value of [true, null, [], 'balanced', { enabled: 1 }, { enabled: 'true' },
    { mode: null }, { mode: ['lite'] }, { mode: 'expensive' }, { mode: 'Balanced' }]) {
    const raw = JSON.stringify({ modules: { visualExplain: value } });
    fs.writeFileSync(opts.configPath, raw);
    const parsed = loadModulesConfig(opts);
    assert.equal(parsed.__configCorrupted, true);
    assert.deepEqual(parsed.modules.visualExplain, defaults);
    assert.equal(fs.readFileSync(opts.configPath, 'utf8'), raw);
  }
  const valid = fixture();
  const cfg = loadModulesConfig(valid);
  cfg.modules.visualExplain = { enabled: true, mode: 'balanced' };
  saveModulesConfig(cfg, valid);
  assert.deepEqual(loadModulesConfig(valid).modules.visualExplain, cfg.modules.visualExplain);
});

test('the two concise rule presets cover everyday examples, real data and exemptions', () => {
  assert.equal(BEGIN, '<!-- BEGIN AGY-CONTEXT-VIEWER:VISUAL-EXPLAIN -->');
  assert.equal(END, '<!-- END AGY-CONTEXT-VIEWER:VISUAL-EXPLAIN -->');
  const lite = buildVisualExplainRuleBlock({ mode: 'lite', hasPython: true });
  assert.ok(lite.startsWith(BEGIN) && lite.endsWith(END));
  for (const term of ['选购', '预算', '房贷', '行程', '审批', '备考', '账单', '问卷', '读书', '分工', '医学', '物理',
    '短答', '闲聊', '翻译', '润色', '纯文字', 'ASCII', 'generative_ui', 'SVG', 'Mermaid', '本机 Python', '编造']) {
    assert.ok(lite.includes(term), term);
  }
  assert.match(lite, /不主动调用生图模型/);
  assert.match(lite, /明确要求.*插画.*写实/);
  const balanced = buildVisualExplainRuleBlock({ mode: 'balanced', hasPython: false });
  assert.match(balanced, /空间.*科普.*演示.*生图模型/);
  assert.doesNotMatch(balanced, /优先使用本机 Python/);
  assert.match(balanced, /未检测到.*SVG/);
  assert.ok(lite.length < 650 && balanced.length < 650);
});

test('byte-for-byte round trips preserve BOM, front matter, foreign blocks, whitespace and absent final newlines', () => {
  for (const original of ['', '\ufeff', ' \n\n', 'No final newline  ', 'CR only\r', 'line 1\r\nline 2\r\n\r\n',
    '\ufeff---\r\nname: rules\r\n---\r\n' + CHINESE_WORK_STEPS_GEMINI_BLOCK + '\n  \r\n' + ANTI_SILENCE_NUDGE_GEMINI_BLOCK + '\t',
    '中文规则\n\n# 我的规则  \n']) {
    const opts = fixture(original);
    const run = (enabled, mode = 'lite') => syncVisualExplainRuleBlock({ ...opts, enabled, mode, hasPython: true });
    const read = () => fs.readFileSync(opts.geminiMdPath, 'utf8');
    assert.equal(run(false).changed, false);
    const enabled = run(true);
    assert.equal(enabled.ok, true);
    assert.equal(enabled.changed, true);
    assert.equal(fs.readFileSync(opts.geminiMdPath + '.visual-explain.bak', 'utf8'), original);
    const first = read();
    assert.ok(first.startsWith(original));
    assert.equal(first.split(BEGIN).length, 2);
    if (original.includes('\r\n')) assert.doesNotMatch(first.slice(original.length), /(?<!\r)\n/);
    const stats = fs.statSync(opts.geminiMdPath, { bigint: true });
    assert.equal(run(true).changed, false);
    assert.equal(fs.statSync(opts.geminiMdPath, { bigint: true }).ino, stats.ino);
    assert.equal(read(), first);
    assert.equal(run(true, 'balanced').changed, true);
    assert.equal(read().split(BEGIN).length, 2);
    assert.match(read(), /可适度调用生图模型/);
    assert.equal(run(false).changed, true);
    assert.deepEqual(fs.readFileSync(opts.geminiMdPath), Buffer.from(original));
    assert.equal(run(false).changed, false);
  }
});

test('disable preserves user lines added after activation and only removes an empty file created by this feature', () => {
  const opts = fixture();
  const run = enabled => syncVisualExplainRuleBlock({ ...opts, enabled, mode: 'lite' });
  assert.equal(run(false).changed, false);
  assert.equal(fs.existsSync(path.dirname(opts.geminiMdPath)), false);
  assert.equal(run(true).ok, true);
  assert.equal(run(false).ok, true);
  assert.equal(fs.existsSync(opts.geminiMdPath), false);
  assert.equal(run(true).ok, true);
  fs.appendFileSync(opts.geminiMdPath, 'Added after activation  \r\n');
  assert.equal(run(false).ok, true);
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'Added after activation  \r\n');
  const user = 'Before  \r\n\r\n' + buildVisualExplainRuleBlock() + '\r\nAfter  \n\n';
  fs.writeFileSync(opts.geminiMdPath, user);
  assert.equal(run(true).ok, true);
  assert.equal(run(false).ok, true);
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'Before  \r\n\r\nAfter  \n\n');
});

test('ambiguous markers, non-UTF-8 files, linked directories, hard links and non-file backups fail without touching rules', () => {
  const block = buildVisualExplainRuleBlock();
  for (const raw of [BEGIN, END, END + '\n' + BEGIN, block + '\n' + block, 'inline ' + block,
    BEGIN + '\n' + CHINESE_WORK_STEPS_GEMINI_BLOCK + '\n' + END, BEGIN + '\nunclosed',
    Buffer.from([0xff, 0xfe, 0x45, 0x00])]) {
    const opts = fixture(raw);
    for (const enabled of [true, false]) {
      assert.equal(syncVisualExplainRuleBlock({ ...opts, enabled }).ok, false);
      assert.deepEqual(fs.readFileSync(opts.geminiMdPath), Buffer.from(raw));
      assert.equal(fs.existsSync(opts.geminiMdPath + '.visual-explain.bak'), false);
    }
  }
  const opts = fixture('private rules');
  const linked = path.join(opts.homeDir, 'alias');
  fs.symlinkSync(path.dirname(opts.geminiMdPath), linked, process.platform === 'win32' ? 'junction' : 'dir');
  const alias = path.join(linked, 'GEMINI.md');
  assert.equal(syncVisualExplainRuleBlock({ geminiMdPath: alias, enabled: true }).ok, false);
  const hard = path.join(opts.homeDir, 'other.md');
  fs.linkSync(opts.geminiMdPath, hard);
  assert.equal(syncVisualExplainRuleBlock({ ...opts, enabled: true }).ok, false);
  assert.equal(fs.readFileSync(hard, 'utf8'), 'private rules');
  const blocked = fixture('keep');
  fs.mkdirSync(blocked.geminiMdPath + '.visual-explain.bak');
  assert.equal(syncVisualExplainRuleBlock({ ...blocked, enabled: true }).ok, false);
  assert.equal(fs.readFileSync(blocked.geminiMdPath, 'utf8'), 'keep');
});

test('status is read-only, validates inputs before probing and only trusts Python and paths supplied by the host', async () => {
  const opts = fixture();
  const foreign = fixture('untouched');
  let probes = 0;
  opts.detectPython = async () => { probes++; return true; };
  const initial = await handleVisualExplainConfig({}, opts);
  assert.equal(initial.ok, true);
  assert.equal(initial.mode, 'lite');
  assert.equal(initial.enabled, false);
  assert.equal(initial.hasPython, true);
  for (const request of [null, [], { enabled: 'true', mode: 'lite' }, { mode: 'balanced' },
    { enabled: true, mode: 'LITE' }, { enabled: false }, { enabled: true, mode: 'lite', hasPython: true },
    { enabled: true, mode: 'lite', geminiMdPath: foreign.geminiMdPath }, { configPath: foreign.configPath }]) {
    assert.equal((await handleVisualExplainConfig(request, opts)).ok, false);
  }
  assert.equal(probes, 1);
  assert.equal(fs.existsSync(opts.configPath), false);
  assert.equal(fs.existsSync(opts.geminiMdPath), false);
  assert.equal(fs.readFileSync(foreign.geminiMdPath, 'utf8'), 'untouched');
  assert.equal((await handleVisualExplainConfig({ enabled: false, mode: 'balanced' }, opts)).ok, true);
  assert.equal(fs.existsSync(opts.geminiMdPath), false);
  assert.equal(loadModulesConfig(opts).modules.visualExplain.mode, 'balanced');
  assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'balanced' }, opts)).ok, true);
  assert.match(fs.readFileSync(opts.geminiMdPath, 'utf8'), /优先使用本机 Python/);
  opts.detectPython = async () => false;
  assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).ok, true);
  const lite = fs.readFileSync(opts.geminiMdPath, 'utf8');
  assert.match(lite, /未检测到本机 Python/);
  assert.doesNotMatch(lite, /可适度调用生图/);
  assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).changed, false);
  assert.equal((await handleVisualExplainConfig({ enabled: false, mode: 'lite' }, opts)).ok, true);
  assert.equal(fs.existsSync(opts.geminiMdPath), false);
});

test('a failed configuration save rolls back only our own write and never overwrites a concurrent edit', () => {
  for (const original of [undefined, 'user writing\r\n']) {
    const opts = fixture(original);
    const fail = () => { throw new Error('disk full'); };
    const res = syncVisualExplainRuleBlock({ ...opts, enabled: true }, fail);
    assert.equal(res.reason, 'config_write_failed');
    if (original) assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), original);
    else assert.equal(fs.existsSync(opts.geminiMdPath), false);
  }
  const opts = fixture('rules');
  const conflict = syncVisualExplainRuleBlock({ ...opts, enabled: true }, () => {
    fs.writeFileSync(opts.geminiMdPath, 'independent update');
    throw new Error('save failed');
  });
  assert.equal(conflict.reason, 'rollback_conflict');
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'independent update');
  assert.equal(fs.readFileSync(opts.geminiMdPath + '.visual-explain.bak', 'utf8'), 'rules');
});

test('conflicting saves and corrupt configuration cannot overwrite rules or unrelated module preferences', async () => {
  const opts = fixture('keep');
  const { acquireFileLock } = require('../lib/modules-config');
  const cfg = { modules: { visualExplain: { enabled: false, mode: 'lite' }, futureModule: { key: 'value' } }, extra: 13 };
  fs.writeFileSync(opts.configPath, JSON.stringify(cfg));
  const change = () => handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts);
  const lock = acquireFileLock(opts.geminiMdPath, 0, { stateDir: opts.stateDir });
  try {
    assert.equal((await change()).reason, 'busy');
    assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'keep');
  } finally { lock.release(); }
  assert.equal((await change()).ok, true);
  const saved = JSON.parse(fs.readFileSync(opts.configPath, 'utf8'));
  assert.deepEqual(saved.modules.futureModule, cfg.modules.futureModule);
  assert.equal(saved.extra, 13);
  const rules = fs.readFileSync(opts.geminiMdPath);
  fs.writeFileSync(opts.configPath, 'not-json');
  assert.equal((await handleVisualExplainConfig({ enabled: false, mode: 'lite' }, opts)).ok, false);
  assert.equal(fs.readFileSync(opts.configPath, 'utf8'), 'not-json');
  assert.deepEqual(fs.readFileSync(opts.geminiMdPath), rules);
});

test('a valid rule file near the read limit cannot grow beyond what disable can read', () => {
  const original = Buffer.alloc(8 * 1024 * 1024 - 8, 0x61);
  const opts = fixture(original);
  assert.equal(syncVisualExplainRuleBlock({ ...opts, enabled: true }).ok, false);
  assert.equal(fs.statSync(opts.geminiMdPath).size, original.length);
  assert.deepEqual(fs.readFileSync(opts.geminiMdPath), original);
  assert.equal(fs.existsSync(opts.geminiMdPath + '.visual-explain.bak'), false);
  assert.equal(syncVisualExplainRuleBlock(null).ok, false);
});

test('switching presets preserves the pre-enable backup and never replaces an unrelated snapshot', () => {
  const opts = fixture('first');
  const backup = opts.geminiMdPath + '.visual-explain.bak';
  const save = (enabled, mode = 'lite') => syncVisualExplainRuleBlock({ ...opts, enabled, mode });
  assert.equal(save(true).ok, true);
  assert.equal(save(true, 'balanced').ok, true);
  assert.equal(save(false).ok, true);
  assert.equal(fs.readFileSync(backup, 'utf8'), 'first');
  fs.writeFileSync(opts.geminiMdPath, 'second');
  assert.equal(save(true).ok, true);
  assert.equal(fs.readFileSync(backup, 'utf8'), 'first');
  const dir = path.dirname(backup);
  const snapshots = fs.readdirSync(dir).filter(name => name.startsWith(path.basename(backup) + '.'));
  assert.equal(snapshots.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, snapshots[0]), 'utf8'), 'second');
  assert.equal(save(false).ok, true);
  assert.equal(save(true).ok, true);
  assert.equal(fs.readdirSync(dir).length, 3);
});

test('nested managed sections and an aliased module configuration cannot be rewritten', async () => {
  const initial = '<!-- BEGIN AGY-CONTEXT-VIEWER:OTHER -->\n' + buildVisualExplainRuleBlock()
    + '\n<!-- END AGY-CONTEXT-VIEWER:OTHER -->\n';
  const nested = fixture(initial);
  assert.equal(syncVisualExplainRuleBlock({ ...nested, enabled: false }).ok, false);
  assert.equal(fs.readFileSync(nested.geminiMdPath, 'utf8'), initial);
  const opts = fixture('keep');
  fs.writeFileSync(opts.configPath, '{"modules":{}}');
  fs.linkSync(opts.configPath, path.join(opts.homeDir, 'alias.json'));
  assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).ok, false);
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'keep');
  assert.equal(fs.readFileSync(opts.configPath, 'utf8'), '{"modules":{}}');
});

test('the Python 3 probe is asynchronous, isolated and shared between settings reads', () => {
  // A fresh process keeps the collector's module cache and PATH out of other tests.
  const script = `
    const assert = require('node:assert/strict');
    const cp = require('node:child_process');
    const calls = [];
    cp.spawnSync = () => { throw new Error('no synchronous PATH probes'); };
    cp.execFile = (exe, args, options, done) => {
      calls.push({ exe, args, options });
      setImmediate(() => done(null, process.env.TEST_MAJOR));
    };
    const { hasPythonForPlotting } = require('./lib/meter-collector');
    const probe = hasPythonForPlotting();
    assert.equal(probe, hasPythonForPlotting());
    probe.then(ready => {
      assert.equal(ready, process.env.TEST_MAJOR === '3');
      assert.equal(calls.length, ready ? 1 : process.platform === 'win32' ? 3 : 2);
      for (const { exe, args, options } of calls) {
        assert.ok(['python', 'python3', 'py'].includes(exe));
        assert.deepEqual(args.slice(0, 4), ['-I', '-S', '-B', '-c']);
        assert.ok(options.windowsHide && options.timeout > 0 && !options.shell);
        assert.ok(!args.join(' ').includes('pip'));
      }
    });
  `;
  for (const major of ['3', '2']) {
    require('node:child_process').execFileSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'), windowsHide: true, timeout: 12000,
      env: { ...process.env, AG_METER_PYTHON: '', TEST_MAJOR: major }
    });
  }
});

test('visual, work step and anti-silence toggles share one file and keep each other and user rules intact', async () => {
  const api = require('../lib/meter-rehydrate');
  for (const [before, order] of [
    ['\ufeff# Notes  \r\n\r\nKeep the original spaces  \r\n\r\n', ['steps', 'nudge', 'visual']],
    ['No final newline', ['visual', 'nudge', 'steps']],
    ['No final newline\r\nAnother line  ', ['nudge', 'visual', 'steps']],
    ['', ['steps', 'visual', 'nudge']],
    [undefined, ['visual', 'steps', 'nudge']],
    ['\ufeff', ['nudge', 'steps', 'visual']]
  ]) {
    const opts = fixture(before);
    opts.configDir = path.join(path.dirname(opts.geminiMdPath), 'config');
    opts._pythonProbe = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    fs.mkdirSync(opts.configDir, { recursive: true });
    const read = () => fs.existsSync(opts.geminiMdPath) ? fs.readFileSync(opts.geminiMdPath, 'utf8') : undefined;
    const toggle = {
      visual: enabled => handleVisualExplainConfig({ enabled, mode: 'balanced' }, opts),
      steps: enabled => api.syncWorkStepsGeminiRuleAsync({ ...opts, enabled }),
      nudge: enabled => enabled ? api.applyAntiSilenceNudge(opts) : api.disableAntiSilenceNudge(opts)
    };
    const markers = { visual: BEGIN, steps: api.WORK_STEPS_GEMINI_MD_BEGIN_MARKER, nudge: api.GEMINI_MD_BEGIN_MARKER };
    const on = new Set();
    const update = async (name, enabled) => {
      const result = await toggle[name](enabled);
      assert.equal(result.ok, true, name);
      if (enabled) on.add(name);
      else on.delete(name);
      const text = read() || '';
      assert.ok(text.startsWith(before || ''));
      for (const [id, marker] of Object.entries(markers)) {
        assert.equal(text.split(marker).length - 1, Number(on.has(id)), id);
      }
      assert.equal(loadModulesConfig(opts).modules.visualExplain.enabled, on.has('visual'));
    };
    for (const id of order) await update(id, true);
    const all = read();
    for (const id of order) await update(id, true);
    assert.equal(read(), all);
    assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).ok, true);
    assert.equal(loadModulesConfig(opts).modules.antiSilenceNudge.enabled, true);
    assert.ok(read().includes(markers.steps));
    for (const id of order) await update(id, false);
    assert.equal(read(), before);
  }
});

test('refuse an insertion into an unclosed earlier rule before taking a backup or saving settings', async () => {
  for (const start of ['<!-- BEGIN AGY-CONTEXT-VIEWER:OTHER -->', require('../lib/meter-rehydrate').WORK_STEPS_GEMINI_MD_BEGIN_MARKER]) {
    const before = '# Notes\n' + start + '\nunclosed\n';
    const opts = fixture(before);
    const enabled = await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts);
    assert.equal(enabled.reason, 'invalid_markers');
    assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), before);
    assert.equal(fs.existsSync(opts.geminiMdPath + '.visual-explain.bak'), false);
    assert.equal(fs.existsSync(opts.configPath), false);
  }
});

test('settings report the actual preset and signal rule or Python drift without silently changing the file', async () => {
  const balanced = buildVisualExplainRuleBlock({ mode: 'balanced', hasPython: false });
  const opts = fixture('# Notes\r\n' + balanced.replaceAll('\n', '\r\n') + '\r\n');
  const original = fs.readFileSync(opts.geminiMdPath);
  const restored = await handleVisualExplainConfig({}, opts);
  assert.equal(restored.enabled, true);
  assert.equal(restored.mode, 'balanced');
  assert.equal(restored.drift, true);
  assert.equal(fs.existsSync(opts.configPath), false);
  fs.writeFileSync(opts.configPath, JSON.stringify({ modules: { visualExplain: { enabled: true, mode: 'lite' } } }));
  assert.equal((await handleVisualExplainConfig({}, opts)).drift, true);
  fs.writeFileSync(opts.configPath, JSON.stringify({ modules: { visualExplain: { enabled: true, mode: 'balanced' } } }));
  assert.equal((await handleVisualExplainConfig({}, opts)).drift, false);
  assert.equal((await handleVisualExplainConfig({}, { ...opts, detectPython: () => true })).drift, true);
  assert.deepEqual(fs.readFileSync(opts.geminiMdPath), original);
  fs.writeFileSync(opts.geminiMdPath, balanced.replace('## ', '## edited '));
  assert.equal((await handleVisualExplainConfig({}, opts)).drift, true);
});

test('a zero-wait save recovers an exited writer but respects an unreadable or active lock', async () => {
  const opts = fixture('keep');
  const { acquireFileLock } = require('../lib/modules-config');
  const lock = acquireFileLock(opts.geminiMdPath, 0, { stateDir: opts.stateDir });
  const save = () => handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts);
  try {
    assert.equal((await save()).reason, 'busy');
    fs.writeFileSync(lock.lockFile, 'invalid pid');
    assert.equal((await save()).reason, 'busy');
    assert.equal(fs.readFileSync(lock.lockFile, 'utf8'), 'invalid pid');
    const child = require('node:child_process').spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
    assert.equal(child.status, 0);
    fs.writeFileSync(lock.lockFile, String(child.pid));
    assert.equal((await save()).ok, true);
    assert.equal(fs.existsSync(lock.lockFile), false);
  } finally { lock.release(); }
});

test('rejected rules cannot partially install or remove the existing anti-silence hook', () => {
  const api = require('../lib/meter-rehydrate');
  const malformed = api.GEMINI_MD_BEGIN_MARKER + '\nincomplete';
  for (const raw of [malformed, Buffer.from([0xff, 0xfe, 0x00]), Buffer.alloc(8 * 1024 * 1024 + 1, 65)]) {
    for (const enable of [true, false]) {
      const opts = fixture('notes');
      opts.configDir = path.join(path.dirname(opts.geminiMdPath), 'config');
      opts._pythonProbe = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
      fs.mkdirSync(opts.configDir, { recursive: true });
      if (!enable) assert.equal(api.applyAntiSilenceNudge(opts).ok, true);
      fs.writeFileSync(opts.geminiMdPath, raw);
      const snapshot = () => [path.join(opts.configDir, 'hooks.json'), path.join(opts.configDir, 'hooks', api.NUDGE_SCRIPT_FILENAME)]
        .map(file => fs.existsSync(file) ? fs.readFileSync(file) : null);
      const before = snapshot();
      const result = enable ? api.applyAntiSilenceNudge(opts) : api.disableAntiSilenceNudge(opts);
      assert.equal(result.ok, false);
      assert.deepEqual(snapshot(), before);
      assert.deepEqual(fs.readFileSync(opts.geminiMdPath), Buffer.from(raw));
      assert.equal(loadModulesConfig(opts).modules.antiSilenceNudge.enabled, !enable);
    }
  }
});

test('the visual configuration route enforces native frame and HTTP authorization and rejects path overrides', async t => {
  const { ipc, ide, live, origin } = await testBridges(t, profile);
  const route = '/visual-explain-config';
  const enable = { enabled: true, mode: 'balanced' };
  const disable = { enabled: false, mode: 'lite' };
  const untouched = fixture('untouched');
  await assert.rejects(ipc(route, enable, { url: origin + '/frame' }), /主聊天窗口/);
  assert.equal((await live(route, enable, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await live(route, enable, { 'X-AG-Context-Token': '' })).status, 403);
  const calls = [p => ipc(route, p), p => ide.dispatch(route, p), async p => (await live(route, p)).json()];
  for (const call of calls) {
    const initial = await call({});
    assert.equal(initial.enabled, false);
    assert.equal(typeof initial.hasPython, 'boolean');
    assert.equal(initial.geminiMdPath, undefined);
    assert.equal(initial.pythonPath, undefined);
    const invalid = await call({ ...enable, geminiMdPath: untouched.geminiMdPath });
    assert.equal(invalid.ok, false);
    assert.equal(fs.readFileSync(untouched.geminiMdPath, 'utf8'), 'untouched');
    assert.equal(fs.existsSync(profile.geminiMdPath), false);
    const result = await call(enable);
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'balanced');
    assert.match(fs.readFileSync(profile.geminiMdPath, 'utf8'), /可适度调用生图/);
    assert.equal((await call(disable)).ok, true);
    assert.equal(fs.existsSync(profile.geminiMdPath), false);
  }
});

test('Chromium: the native settings card exposes risk, two modes, Python fallback, busy state and save feedback', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  const ar = require('../src/renderer/locales/ar.json');
  const de = require('../src/renderer/locales/de.json');
  await evaluate('window.__AG_IDE_PANEL_LOCALES__=' + JSON.stringify({ ar, de }) + ';true');
  const source = name => fs.readFileSync(path.join(__dirname, '../src/renderer', name + '.js'), 'utf8');
  await evaluate('(() => {\n' + source('i18n') + '\n' + source('context-settings-ui') + '\n'
    + 'window.ui={buildNativeSettingsPageCss,buildNativeSettingsPageHtml,initContextSettingsUI,renderContextSettingsUI,'
    + 'applyStaticPanelTranslations,buildPluginSettingsSearchIndex,t,lang:v=>currentPanelLanguage=v}; })()');
  await evaluate('(' + function fixture() {
    ui.lang('zh-CN');
    window.root = document.body.attachShadow({ mode: 'open' });
    const el = document.createElement('div');
    el.innerHTML = ui.buildNativeSettingsPageHtml();
    const card = el.querySelector('#ag-ns-row-visual-explain');
    if (!card) throw new Error('Missing visual guidance setting');
    root.innerHTML = '<style>' + ui.buildNativeSettingsPageCss() + '</style><div id="ag-ns-root" class="ag-ns-root"></div>';
    root.querySelector('#ag-ns-root').append(card);
    window.row = card;
    window.sw = row.querySelector('[role=switch]');
    window.choice = mode => row.querySelector('[data-val="' + mode + '"]');
    window.badge = row.querySelector('#ag-ns-visual-python');
    window.receipt = row.querySelector('#ag-ns-visual-feedback');
    window.calls = [];
    window.paint = (enabled, mode, hasPython, busy, message = '') => {
      const settings = { visualExplainEnabled: enabled, visualExplainMode: mode };
      const status = {
        switchFeedback: { visualExplainEnabled: { disabled: busy, busy } },
        visualExplain: { hasPython, disabled: busy, message, tone: 'ok', drift: enabled }
      };
      ui.renderContextSettingsUI(root, { settings, status, t: ui.t });
      ui.applyStaticPanelTranslations(root);
    };
    ui.initContextSettingsUI(root, { onChange: (name, value) => calls.push([name, value]) });
    paint(false, 'lite', false, false);
  }.toString() + ')()');
  const text = await evaluate('row.textContent');
  for (const token of ['图文辅助讲解', 'GEMINI.md', '5H / 7D', 'Token', '轻量省额', '图文并重']) assert.ok(text.includes(token), token);
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'false');
  assert.equal(await evaluate('choice("lite").getAttribute("aria-checked")'), 'true');
  assert.equal(await evaluate('row.querySelector("#ag-ns-desc-visualExplainEnabled").offsetWidth'), 0);
  assert.ok(await evaluate('row.querySelector("#ag-ns-visual-summary").textContent.includes("GEMINI.md")'));
  await click('row.querySelector("#ag-ns-visual-info")');
  await waitFor('row.querySelector("#ag-ns-visual-detail").matches(":popover-open")');
  assert.equal(await evaluate('badge.offsetWidth > 0 && calls.length === 0'), true);
  await key('Escape');
  await waitFor('!row.querySelector("#ag-ns-visual-detail").matches(":popover-open")');
  assert.equal(await evaluate('calls.length'), 0);
  assert.match(await evaluate('badge.textContent'), /未检测到.*SVG/);
  await click('sw');
  await waitFor('calls.length === 1');
  assert.deepEqual(await evaluate('calls[0]'), ['visualExplainEnabled', true]);
  await evaluate('paint(false, "lite", false, true)');
  assert.equal(await evaluate('sw.disabled && choice("balanced").disabled'), true);
  await evaluate('paint(true, "lite", true, false, "saved")');
  assert.match(await evaluate('badge.textContent'), /Python 3.*SVG/);
  assert.equal(await evaluate('receipt.textContent'), 'saved');
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'true');
  await evaluate('choice("lite").focus()');
  await key('ArrowRight');
  await waitFor('calls.length === 2');
  assert.deepEqual(await evaluate('calls[1]'), ['visualExplainMode', 'balanced']);
  await evaluate('ui.lang("en"); paint(true, "balanced", true, false)');
  assert.equal(await evaluate('choice("balanced").getAttribute("aria-checked")'), 'true');
  assert.match(await evaluate('badge.textContent'), /Python 3.*SVG/);
  assert.equal(await evaluate('ui.buildPluginSettingsSearchIndex({t:ui.t}).some(x=>x.targetId===row.id)'), true);
  await evaluate('ui.lang("ar"); paint(false, "lite", true, false)');
  const desc = await evaluate('row.querySelector("#ag-ns-desc-visualExplainEnabled").textContent');
  assert.ok(desc.includes('\u2066~/.gemini/GEMINI.md\u2069'));
  assert.ok(desc.includes('\u20665H / 7D\u2069'));
  assert.ok(ar['visualExplain.desc'].includes('\u2066~/.gemini/GEMINI.md\u2069'));
  for (const lang of ['de', 'ar']) {
    const box = await evaluate('(' + function checkSync(lang) {
      ui.lang(lang);
      row.dir = lang === 'ar' ? 'rtl' : 'ltr';
      row.style.width = '280px';
      paint(true, 'lite', true, false);
      const button = row.querySelector('#ag-ns-visual-sync');
      const css = getComputedStyle(button);
      return [button.offsetHeight >= 30, parseFloat(css.paddingTop) >= 6,
        button.scrollHeight <= button.clientHeight + 1, button.scrollWidth <= button.clientWidth + 1];
    }.toString() + ')("' + lang + '")');
    assert.deepEqual(box, [true, true, true, true], lang);
  }
});

test('built renderer: actual settings navigation reads once, saves both choices and preserves confirmed state after failure', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.visualCalls = [];
    window.contextMeterAPI.readLocalMedia = async () => ({ ok: false });
    window.rejectNext = false;
    let saved = { enabled: false, mode: 'lite' };
    window.contextMeterAPI.visualExplainConfig = async payload => {
      visualCalls.push(payload);
      if (window.rejectNext) {
        window.rejectNext = false;
        return { ok: false, reason: 'config_write_failed' };
      }
      if (Object.keys(payload).length) saved = payload;
      return { ok: true, hasPython: true, drift: visualCalls.length === 1, ...saved };
    };
  });
  if (!page) return;
  const { evaluate, waitFor, click } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.querySelector("#ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-kernel")');
  assert.deepEqual(await evaluate('visualCalls'), []);
  await evaluate('window.settingsRoot=document.querySelector("#ag-cm-host-settings-page").shadowRoot;'
    + 'window.sw=settingsRoot.getElementById("ag-ns-sw-visualExplainEnabled");'
    + 'window.choice=settingsRoot.querySelector("[data-ag-ns-seg=visualExplainMode] [data-val=balanced]");'
    + 'window.receipt=settingsRoot.getElementById("ag-ns-visual-feedback");'
    + 'settingsRoot.getElementById("ag-ns-flat-tab-kernel").click()');
  await waitFor('sw.offsetWidth && !sw.disabled && visualCalls.length');
  assert.deepEqual(await evaluate('visualCalls'), [{}]);
  await evaluate('window.syncButton=settingsRoot.getElementById("ag-ns-visual-sync")');
  assert.equal(await evaluate('syncButton?.hidden === false && receipt.dataset.tone === "warn"'), true);
  await click('syncButton');
  await waitFor('syncButton.hidden && !sw.disabled');
  assert.deepEqual(await evaluate('visualCalls'), [{}, { enabled: false, mode: 'lite' }]);
  await click('sw');
  await waitFor('sw.getAttribute("aria-checked")==="true" && !sw.disabled');
  assert.deepEqual(await evaluate('visualCalls.at(-1)'), { enabled: true, mode: 'lite' });
  const callsBeforeMode = await evaluate('visualCalls.length');
  await click('choice');
  await waitFor(`visualCalls.length > ${callsBeforeMode} && choice.getAttribute("aria-checked")==="true" && !choice.disabled`);
  assert.deepEqual(await evaluate('visualCalls.at(-1)'), { enabled: true, mode: 'balanced' });
  // Include the real media card when both optional features are packaged.
  await evaluate('window.toMedia=settingsRoot.getElementById("ag-ns-visual-media-settings");'
    + 'window.toVisual=settingsRoot.getElementById("ag-ns-media-visual-settings")');
  if (await evaluate('!!settingsRoot.getElementById("ag-ns-row-inline-media")')) {
    const writes = await evaluate('visualCalls.filter(c=>Object.keys(c).length)');
    await click('toMedia');
    await waitFor('toVisual.offsetWidth && settingsRoot.activeElement?.dataset.val==="collapsed"');
    await click('settingsRoot.querySelector("[data-ag-ns-seg=inlineMediaMode] [data-val=off]")');
    await waitFor('__testSavedPayloads.some(p=>p.inlineMediaMode==="off")');
    await click('toVisual');
    await waitFor('settingsRoot.activeElement===sw');
    assert.match(await evaluate('settingsRoot.getElementById("ag-ns-visual-media-hint").textContent'), /关闭/);
    assert.deepEqual(await evaluate('visualCalls.filter(c=>Object.keys(c).length)'), writes);
  } else {
    assert.equal(await evaluate('toMedia.hidden && !toVisual'), true);
    assert.match(await evaluate('settingsRoot.getElementById("ag-ns-visual-media-hint").textContent'), /文件链接/);
  }
  await evaluate('window.rejectNext=true');
  await click('sw');
  await waitFor('receipt.dataset.tone==="error"');
  assert.equal(await evaluate('sw.getAttribute("aria-checked")'), 'true');
  await click('sw');
  await waitFor('sw.getAttribute("aria-checked")==="false" && receipt.dataset.tone==="idle"');
  assert.deepEqual(await evaluate('visualCalls.at(-1)'), { enabled: false, mode: 'balanced' });
  assert.equal(await evaluate('settingsRoot.getElementById("ag-ns-visual-badge")?.classList.contains("is-accent")'), false);
});

test('built renderer: visualExplainMode preserves optimistic selection while saving and rolls back immediately on failure', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.visualCalls = [];
    window.contextMeterAPI.readLocalMedia = async () => ({ ok: false });
    window.delayMs = 0;
    window.rejectNext = false;
    let saved = { enabled: true, mode: 'lite' };
    window.contextMeterAPI.visualExplainConfig = async payload => {
      visualCalls.push(payload);
      if (window.delayMs > 0) await new Promise(r => setTimeout(r, window.delayMs));
      if (window.rejectNext) {
        window.rejectNext = false;
        return { ok: false, reason: 'config_write_failed' };
      }
      if (Object.keys(payload).length) saved = payload;
      return { ok: true, hasPython: true, drift: false, ...saved };
    };
  });
  if (!page) return;
  const { evaluate, waitFor, click } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.querySelector("#ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-kernel")');
  await evaluate('window.settingsRoot=document.querySelector("#ag-cm-host-settings-page").shadowRoot;'
    + 'window.modeBalanced=settingsRoot.querySelector("[data-ag-ns-seg=visualExplainMode] [data-val=balanced]");'
    + 'window.modeLite=settingsRoot.querySelector("[data-ag-ns-seg=visualExplainMode] [data-val=lite]");'
    + 'window.receipt=settingsRoot.getElementById("ag-ns-visual-feedback");'
    + 'settingsRoot.getElementById("ag-ns-flat-tab-kernel").click()');
  await waitFor('modeBalanced.offsetWidth && !modeBalanced.disabled && visualCalls.length');
  assert.equal(await evaluate('modeLite.getAttribute("aria-checked")'), 'true');
  assert.equal(await evaluate('modeBalanced.getAttribute("aria-checked")'), 'false');

  // 1. During an in-flight async save (busy), optimistic selection must NOT snap back to lite
  await evaluate('window.delayMs = 300;');
  const callsBeforeSave = await evaluate('visualCalls.length');
  await click('modeBalanced');
  await waitFor(`visualCalls.length > ${callsBeforeSave} && modeBalanced.disabled === true`);
  const busySnapshot = await evaluate('({ balanced: modeBalanced.getAttribute("aria-checked"), lite: modeLite.getAttribute("aria-checked"), hasOpt: settingsRoot.getElementById("ag-ns-root")._agNsSegOptimistic?.has("visualExplainMode") })');
  assert.deepEqual(busySnapshot, { balanced: 'true', lite: 'false', hasOpt: true }, 'visualExplainMode must keep optimistic highlight during busy save');
  await waitFor('modeBalanced.disabled === false');
  assert.equal(await evaluate('modeBalanced.getAttribute("aria-checked")'), 'true');
  assert.deepEqual(await evaluate('visualCalls.at(-1)'), { enabled: true, mode: 'balanced' });

  // 2. When saving a mode change fails, aria-checked must roll back immediately (without waiting for 1200ms TTL)
  await evaluate('window.delayMs = 0; window.rejectNext = true;');
  const callsBeforeFail = await evaluate('visualCalls.length');
  const failStartMs = Date.now();
  await click('modeLite');
  await waitFor(`visualCalls.length > ${callsBeforeFail} && receipt.dataset.tone === "error" && !modeLite.disabled`);
  const elapsedMs = Date.now() - failStartMs;
  assert.equal(await evaluate('modeBalanced.getAttribute("aria-checked")'), 'true', 'failed mode change must roll back to confirmed balanced');
  assert.equal(await evaluate('modeLite.getAttribute("aria-checked")'), 'false', 'failed optimistic lite choice must be cleared immediately');
  assert.ok(elapsedMs < 1000, `rollback must be immediate on error tone, not wait for 1200ms optimistic TTL (took ${elapsedMs}ms)`);
});

test('guidance links local output next to its explanation even when inline previews are unavailable', async () => {
  for (const mode of ['lite', 'balanced']) {
    for (const hasPython of [true, false]) {
      const opts = fixture('notes');
      const saved = await handleVisualExplainConfig({ enabled: true, mode }, { ...opts, detectPython: async () => hasPython });
      assert.equal(saved.ok, true);
      const raw = fs.readFileSync(opts.geminiMdPath, 'utf8');
      assert.match(raw, /本次.*实际生成.*PNG.*SVG.*20 MiB/);
      assert.match(raw, /同一段.*Markdown.*file:\/\/\//);
      assert.match(raw, /折叠.*关闭.*文字/);
      assert.match(raw, /不.*上传/);
      assert.equal(raw.includes(opts.homeDir), false);
      const disabled = await handleVisualExplainConfig({ enabled: false, mode }, opts);
      assert.equal(disabled.ok, true);
      assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'notes');
    }
  }
});

test('status checks for the three rule types reject oversized or non-UTF-8 files before unbounded reads', async t => {
  const api = require('../lib/meter-rehydrate');
  const opts = fixture('notes');
  opts.configDir = path.join(path.dirname(opts.geminiMdPath), 'config');
  opts._pythonProbe = () => ({ ok: false });
  const read = fs.readFileSync;
  let unbounded = 0;
  t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === opts.geminiMdPath) unbounded++;
    return read(file, ...args);
  });
  for (const invalid of [Buffer.from([0xff, 0xfe]), Buffer.alloc(8 * 1024 * 1024 + 1, 97)]) {
    fs.writeFileSync(opts.geminiMdPath, invalid);
    assert.equal((await handleVisualExplainConfig({}, opts)).ok, false);
    assert.equal(api.inspectWorkStepsGeminiMd(opts.geminiMdPath).safe, false);
    assert.equal(api.getAntiSilenceNudgeStatus(opts).geminiMdManaged, false);
  }
  assert.equal(unbounded, 0);
});

test('Chromium: preview and explanation settings follow each other without changing either preference', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click } = page;
  const source = name => fs.readFileSync(path.join(__dirname, '../src/renderer', name + '.js'), 'utf8');
  await evaluate('(() => {\n' + source('i18n') + '\n' + source('context-settings-ui') + '\n'
    + 'window.ui={buildNativeSettingsPageCss,buildNativeSettingsPageHtml,initContextSettingsUI,renderContextSettingsUI,'
    + 'applyStaticPanelTranslations,t,lang:v=>currentPanelLanguage=v}; })()');
  await evaluate('(' + function fixture() {
    ui.lang('zh-CN');
    window.root = document.body.attachShadow({ mode: 'open' });
    const el = document.createElement('div');
    el.innerHTML = ui.buildNativeSettingsPageHtml();
    const card = el.querySelector('#ag-ns-row-visual-explain');
    const media = el.querySelector('#ag-ns-row-inline-media') || document.createElement('div');
    media.id = 'ag-ns-row-inline-media';
    media.innerHTML = '<div class="ag-ns-row-text"></div><button data-val="off" aria-checked="true">off</button>';
    root.innerHTML = '<style>' + ui.buildNativeSettingsPageCss() + '</style><div id="ag-ns-root" class="ag-ns-root"></div>';
    root.getElementById('ag-ns-root').append(card, media);
    window.byId = id => root.getElementById(id);
    window.renderMode = (inlineMediaMode, inlineMediaAvailable, busy = false) => {
      const settings = { inlineMediaMode, inlineMediaAvailable, visualExplainMode: 'lite', visualExplainEnabled: true };
      const status = { switchFeedback: { visualExplainEnabled: { disabled: busy } }, visualExplain: { hasPython: true, disabled: busy } };
      ui.renderContextSettingsUI(root, { settings, status, t: ui.t });
      ui.applyStaticPanelTranslations(root);
    };
    window.calls = [];
    ui.initContextSettingsUI(root, {
      onNavigateCategory: name => calls.push(name),
      onChange: () => calls.push('write')
    });
    renderMode('expanded', false);
  }.toString() + ')()');
  const hint = 'byId("ag-ns-visual-media-hint")';
  const link = 'byId("ag-ns-visual-media-settings")';
  assert.equal(await evaluate(link + '?.hidden'), true);
  assert.match(await evaluate(hint + '.textContent'), /链接/);
  for (const [value, word] of [['collapsed', '折叠'], ['expanded', '展开'], ['off', '关闭']]) {
    await evaluate('renderMode("' + value + '",true)');
    assert.equal(await evaluate(link + '.hidden'), false);
    assert.ok((await evaluate(hint + '.textContent')).includes(word));
  }
  await click(link);
  await waitFor('root.activeElement?.dataset.val==="off"');
  await evaluate('renderMode("off",true,true)');
  await click('byId("ag-ns-media-visual-settings")');
  const frames = 'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
  await evaluate(frames);
  assert.equal(await evaluate('byId("ag-ns-sw-visualExplainEnabled").disabled'), true);
  await evaluate('renderMode("off",true)');
  await evaluate(frames);
  assert.equal(await evaluate('root.activeElement?.id'), 'ag-ns-sw-visualExplainEnabled');
  assert.deepEqual(await evaluate('calls'), ['sidebar', 'kernel']);
  await evaluate('renderMode("off",true,true)');
  await click('byId("ag-ns-media-visual-settings")');
  await evaluate(frames);
  await evaluate('root.querySelector("[data-val=off]").focus(); renderMode("off",true)');
  await evaluate(frames);
  assert.equal(await evaluate('root.activeElement?.dataset.val'), 'off', 'do not steal focus after the user moved on');
  assert.equal(await evaluate('root.querySelectorAll("#ag-ns-media-visual-settings").length'), 1);
});

test('mismatched or nested adjacent rules block inserts and do not affect the original settings', async () => {
  const a = '<!-- BEGIN AGY-CONTEXT-VIEWER:OTHER -->\n';
  const end = '<!-- END AGY-CONTEXT-VIEWER:OTHER -->\n';
  for (const text of [
    a + CHINESE_WORK_STEPS_GEMINI_BLOCK + '\n',
    a + CHINESE_WORK_STEPS_GEMINI_BLOCK + '\n' + end,
    a + end.replace(':OTHER', ':OTHER2'), end
  ]) {
    const opts = fixture(text);
    const cfg = '{"modules":{}}';
    fs.writeFileSync(opts.configPath, cfg);
    const res = await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts);
    assert.equal(res.reason, 'invalid_markers');
    assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), text);
    assert.equal(fs.readFileSync(opts.configPath, 'utf8'), cfg);
    assert.equal(fs.existsSync(opts.geminiMdPath + '.visual-explain.bak'), false);
  }
});

test('adding guidance cannot make a compact modules file too large to read back', async () => {
  const opts = fixture('notes');
  const compact = JSON.stringify({ modules: { other: { value: 'a'.repeat(8 * 1024 * 1024 - 92) } } });
  fs.writeFileSync(opts.configPath, compact);
  assert.equal((await handleVisualExplainConfig({}, opts)).ok, true);
  const result = await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts);
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'notes');
  assert.equal(fs.readFileSync(opts.configPath, 'utf8') === compact, true);
  assert.equal((await handleVisualExplainConfig({}, opts)).enabled, false);
});

test('a failed lock initialization closes the descriptor and cannot remove a replacement lock', t => {
  const opts = fixture('notes');
  const { acquireFileLock } = require('../lib/modules-config');
  const lock = () => acquireFileLock(opts.geminiMdPath, 0, { stateDir: opts.stateDir });
  const original = lock();
  const file = original.lockFile;
  original.release();
  const write = fs.writeSync;
  let failedFd;
  const fault = t.mock.method(fs, 'writeSync', (fd, data, ...args) => {
    if (data !== String(process.pid)) return write(fd, data, ...args);
    failedFd = fd;
    throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
  });
  try {
    assert.throws(lock);
    assert.ok(Number.isInteger(failedFd));
    assert.throws(() => fs.fstatSync(failedFd), { code: 'EBADF' });
    assert.equal(fs.existsSync(file), false);
  } finally { fault.mock.restore(); }
  const old = lock();
  fs.renameSync(file, file + '.old');
  const replacement = lock();
  old.release();
  assert.equal(fs.readFileSync(file, 'utf8'), String(process.pid));
  replacement.release();
  assert.equal(fs.existsSync(file), false);
});

for (const retry of ['button', 'return to tab']) {
  test('built renderer: failed visual settings read can immediately retry via ' + retry, { timeout: 30000 }, async t => {
    const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir, function setup() {
      window.reads = [];
      window.contextMeterAPI.visualExplainConfig = async payload => {
        reads.push(payload);
        if (reads.length === 1) return { ok: false, reason: 'config_read_failed' };
        return { ok: true, enabled: true, mode: 'balanced', hasPython: false };
      };
    });
    if (!page) return;
    const { evaluate, click, waitFor } = page;
    await waitFor('document.getElementById("ag-cm-host-settings-nav")');
    await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
    await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-kernel")');
    await evaluate('window.uiRoot=document.getElementById("ag-cm-host-settings-page").shadowRoot;'
      + 'window.byId=id=>uiRoot.getElementById("ag-ns-"+id); window.sw=byId("sw-visualExplainEnabled");'
      + 'window.feedback=byId("visual-feedback"); window.retryRead=byId("visual-sync"); byId("flat-tab-kernel").click()');
    await waitFor('feedback.dataset.tone==="error" && sw.disabled');
    if (retry === 'button') {
      assert.equal(await evaluate('!retryRead.hidden && !retryRead.disabled'), true);
      assert.match(await evaluate('feedback.textContent'), /读取/);
      assert.match(await evaluate('retryRead.textContent'), /重试/);
      await click('retryRead');
    } else {
      await evaluate('byId("flat-tab-sidebar").click()');
      await waitFor('!sw.offsetWidth');
      await evaluate('byId("flat-tab-kernel").click()');
    }
    await waitFor('sw.offsetWidth && !sw.disabled && sw.getAttribute("aria-checked")==="true"');
    assert.deepEqual(await evaluate('reads'), [{}, {}]);
    assert.equal(await evaluate('retryRead.hidden && feedback.hidden'), true);
    assert.equal(await evaluate('uiRoot.querySelector("[data-ag-ns-seg=visualExplainMode] [data-val=balanced]").disabled'), false);
  });
}

test('all three rule writers refuse a competing change before touching hooks, scripts, modules or user notes', async () => {
  const api = require('../lib/meter-rehydrate');
  const { acquireFileLock } = require('../lib/modules-config');
  const opts = fixture('user notes');
  opts.configDir = path.join(path.dirname(opts.geminiMdPath), 'config');
  opts._pythonProbe = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
  fs.mkdirSync(opts.configDir, { recursive: true });
  const snapshot = () => [opts.geminiMdPath, opts.configPath, path.join(opts.configDir, 'hooks.json'),
    path.join(opts.configDir, 'hooks', api.NUDGE_SCRIPT_FILENAME)]
    .map(file => fs.existsSync(file) ? fs.readFileSync(file) : null);
  for (const enabled of [true, false]) {
    const lock = acquireFileLock(opts.geminiMdPath, 0, { stateDir: opts.stateDir });
    try {
      const before = snapshot();
      for (const write of [
        () => handleVisualExplainConfig({ enabled, mode: 'lite' }, opts),
        () => api.syncWorkStepsGeminiRuleAsync({ ...opts, enabled }),
        () => enabled ? api.applyAntiSilenceNudge(opts) : api.disableAntiSilenceNudge(opts),
        () => enabled ? api.applyAntiSilenceNudgeAsync(opts) : api.disableAntiSilenceNudgeAsync(opts)
      ]) {
        const result = await write();
        assert.equal(result.ok, false);
        assert.equal(result.reason, 'busy');
        assert.ok(!JSON.stringify(result).includes(opts.homeDir));
        assert.deepEqual(snapshot(), before);
      }
    } finally { lock.release(); }
    assert.equal((await api.syncWorkStepsGeminiRuleAsync({ ...opts, enabled })).ok, true);
    assert.equal((enabled ? api.applyAntiSilenceNudge(opts) : api.disableAntiSilenceNudge(opts)).ok, true);
    assert.equal((await handleVisualExplainConfig({ enabled, mode: 'lite' }, opts)).ok, true);
  }
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), 'user notes');
});

test('G9: 3-tier Conda > Local Python > Bundled probe filters WindowsApps stub and ranks multi-Conda envs', async () => {
  const {
    probeVisualExplainEnvironments,
    isWindowsAppsPythonStub
  } = require('../lib/meter-rehydrate');

  assert.equal(isWindowsAppsPythonStub('C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe', 'win32'), true);
  assert.equal(isWindowsAppsPythonStub('D:\\programming\\dependence\\Anaconda\\python.exe', 'win32'), false);

  const report = await probeVisualExplainEnvironments({
    platform: 'win32',
    stateDir: fixture().stateDir,
    _discoverCandidates: async () => [
      { executable: 'C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe', tier: 2, tierLabel: 'Local Python', name: 'stub' },
      { executable: 'C:\\Antigravity\\resources\\python\\python.exe', tier: 3, tierLabel: 'Antigravity Bundled', name: 'Antigravity Python' },
      { executable: 'D:\\Python312\\python.exe', tier: 2, tierLabel: 'Local Python', name: 'python312' },
      { executable: 'D:\\Anaconda\\envs\\viz\\python.exe', tier: 1, tierLabel: 'Conda', name: 'conda:viz' },
      { executable: 'D:\\Anaconda\\python.exe', tier: 1, tierLabel: 'Conda', name: 'conda:base', isActiveConda: true }
    ],
    _probeExecutable: async exe => {
      if (exe.includes('envs\\viz')) {
        return { major: 3, minor: 11, version: '3.11.8', executable: exe, packages: { matplotlib: false, pillow: true, numpy: true, seaborn: false } };
      }
      if (exe.includes('Anaconda\\python.exe')) {
        return { major: 3, minor: 12, version: '3.12.4', executable: exe, packages: { matplotlib: true, pillow: true, numpy: true, seaborn: true } };
      }
      return { major: 3, minor: 12, version: '3.12.0', executable: exe, packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false } };
    }
  });

  assert.equal(report.ok, true);
  assert.equal(report.environments.length, 4);
  assert.equal(report.environments.some(e => e.executable.includes('WindowsApps')), false);
  assert.equal(report.environments[0].tier, 1);
  assert.equal(report.environments[0].name, 'conda:base');
  assert.equal(report.environments[0].ready, true);
  assert.equal(report.environments[1].name, 'conda:viz');
  assert.deepEqual(report.environments[1].missingCore, ['matplotlib']);
  assert.equal(report.environments[2].tier, 2);
  assert.equal(report.environments[3].tier, 3);
  assert.equal(report.selected.executable, 'D:\\Anaconda\\python.exe');

  // Verify no hardcoded personal machine paths remain in lib/meter-rehydrate.js
  const rehydrateSrc = fs.readFileSync(path.join(__dirname, '../lib/meter-rehydrate.js'), 'utf8');
  assert.equal(rehydrateSrc.includes('D:\\\\programming\\\\dependence'), false, 'must not hardcode personal drive paths');

  // Multi-Conda ranking prefers a ready env with full plotting libs over an active Conda env missing core libs
  const readyRank = await probeVisualExplainEnvironments({
    platform: 'win32',
    stateDir: fixture().stateDir,
    _discoverCandidates: async () => [
      { executable: 'C:\\Conda\\envs\\bare\\python.exe', tier: 1, tierLabel: 'Conda', name: 'conda:bare', isActiveConda: true },
      { executable: 'C:\\Conda\\envs\\plotting\\python.exe', tier: 1, tierLabel: 'Conda', name: 'conda:plotting', isActiveConda: false }
    ],
    _probeExecutable: async exe => exe.includes('plotting')
      ? { major: 3, minor: 12, version: '3.12.4', executable: exe, packages: { matplotlib: true, pillow: true, numpy: true, seaborn: true } }
      : { major: 3, minor: 12, version: '3.12.4', executable: exe, packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false } }
  });
  assert.equal(readyRank.selected.name, 'conda:plotting');
});

test('G9: allowlisted one-click dep install blocks arbitrary packages/injection, enforces re-entrancy lock and syncs GEMINI.md', async () => {
  const {
    installVisualExplainDeps,
    handleVisualExplainEnv,
    handleVisualExplainConfig
  } = require('../lib/meter-rehydrate');

  for (const badPkgs of [[], ['requests'], ['matplotlib; calc.exe'], ['pillow && whoami'], ['../evil']]) {
    const denied = await installVisualExplainDeps({ pythonPath: 'D:\\Anaconda\\python.exe', packages: badPkgs }, {
      _execInstall: async () => { throw new Error('must never execute'); }
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.reason, 'invalid_package');
  }

  let installedSet = new Set(['numpy']);
  let capturedCall = null;
  let releaseGate;
  const gatePromise = new Promise(resolve => { releaseGate = resolve; });
  const installOpts = {
    platform: 'win32',
    _execInstall: async (exe, args, opts) => {
      capturedCall = { exe, args, opts };
      await gatePromise;
      for (const p of args) if (['matplotlib', 'pillow', 'numpy', 'seaborn'].includes(p)) installedSet.add(p);
      return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib pillow' };
    },
    _probeExecutable: async exe => ({
      major: 3, minor: 12, version: '3.12.4', executable: exe,
      packages: {
        matplotlib: installedSet.has('matplotlib'),
        pillow: installedSet.has('pillow'),
        numpy: installedSet.has('numpy'),
        seaborn: installedSet.has('seaborn')
      }
    })
  };

  const firstRun = installVisualExplainDeps({ pythonPath: 'D:\\Anaconda\\python.exe', packages: ['matplotlib', 'pillow'] }, installOpts);
  const concurrent = await installVisualExplainDeps({ pythonPath: 'D:\\Anaconda\\python.exe', packages: ['matplotlib'] }, installOpts);
  assert.equal(concurrent.ok, false);
  assert.equal(concurrent.reason, 'install_in_progress');
  releaseGate();
  const done = await firstRun;
  assert.equal(done.ok, true);
  assert.deepEqual(done.installed, ['matplotlib', 'pillow']);
  assert.deepEqual(done.missingCore, []);
  assert.equal(capturedCall.opts.shell, false);
  assert.deepEqual(capturedCall.args, ['-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', 'matplotlib', 'pillow']);

  const opts = fixture('# User Notes\n');
  opts.detectPython = async () => true;
  assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).ok, true);
  const envOpts = {
    ...opts,
    platform: 'win32',
    _discoverCandidates: async () => [
      { executable: 'D:\\Anaconda\\python.exe', tier: 1, tierLabel: 'Conda', name: 'conda:base', isActiveConda: true }
    ],
    _probeExecutable: async exe => ({
      major: 3, minor: 12, version: '3.12.4', executable: exe,
      packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
    })
  };
  const sel = await handleVisualExplainEnv({ action: 'select', pythonPath: 'd:/anaconda/python.exe' }, envOpts);
  assert.equal(sel.ok, true);
  const written = fs.readFileSync(opts.geminiMdPath, 'utf8');
  assert.ok(written.includes('HTML/SVG'), 'HTML/SVG template guidance should be present');
  assert.ok(written.includes('D:\\Anaconda\\python.exe'), 'Selected Conda interpreter should be injected');
  // Switching mode via handleVisualExplainConfig must preserve the selected Conda interpreter line
  const modeSwitch = await handleVisualExplainConfig({ enabled: true, mode: 'balanced' }, envOpts);
  assert.equal(modeSwitch.ok, true);
  const afterSwitch = fs.readFileSync(opts.geminiMdPath, 'utf8');
  assert.ok(afterSwitch.includes('D:\\Anaconda\\python.exe'), 'Mode switch must preserve selected Conda path');
  assert.match(afterSwitch, /可适度调用生图模型/);
  const statusAfter = await handleVisualExplainConfig({}, opts);
  assert.equal(statusAfter.ok, true);
  assert.equal(statusAfter.drift, false);
  assert.equal((await handleVisualExplainConfig({ enabled: false, mode: 'lite' }, opts)).ok, true);
  assert.equal(fs.readFileSync(opts.geminiMdPath, 'utf8'), '# User Notes\n');
});

test('Wave 4 (#8): Tier-1 virtual-env probe distinguishes true venvs from uv/pyenv base runtimes and excludes uv/tools', async () => {
  const osMod = require('node:os');
  const { probeVisualExplainEnvironments } = require('../lib/meter-rehydrate');
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-tier1-'));
  try {
    const mkPy = (rel) => {
      const full = path.join(tmpRoot, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, 'stub', 'utf8');
      return full;
    };
    const isWin = process.platform === 'win32';
    const venvPy = mkPy(isWin ? 'active-venv/Scripts/python.exe' : 'active-venv/bin/python3');
    const uvProjectPy = mkPy(isWin ? 'uv-proj-venv/Scripts/python.exe' : 'uv-proj-venv/bin/python3');
    const uvBasePy = mkPy(isWin ? 'uv-py/cpython-3.12/python.exe' : 'uv-py/cpython-3.12/bin/python3');
    const poetryPy = mkPy(isWin ? 'poetry-envs/demo-proj/Scripts/python.exe' : 'poetry-envs/demo-proj/bin/python3');
    const pyenvBasePy = mkPy(isWin ? 'pyenv-root/versions/3.12.7/python.exe' : 'pyenv-root/versions/3.12.7/bin/python3');
    const pyenvVenvPy = mkPy(isWin ? 'pyenv-root/versions/3.12.7/envs/plot-venv/Scripts/python.exe' : 'pyenv-root/versions/3.12.7/envs/plot-venv/bin/python3');
    const uvToolPy = mkPy(isWin ? 'uv/tools/ruff/Scripts/python.exe' : 'uv/tools/ruff/bin/python3');
    fs.writeFileSync(path.join(tmpRoot, 'active-venv', 'pyvenv.cfg'), 'home = /usr/bin\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'uv-proj-venv', 'pyvenv.cfg'), 'home = /usr/bin\nuv = 0.6.0\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'poetry-envs/demo-proj', 'pyvenv.cfg'), 'home = /usr/bin\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'pyenv-root/versions/3.12.7/envs/plot-venv', 'pyvenv.cfg'), 'home = /usr/bin\n', 'utf8');

    const report = await probeVisualExplainEnvironments({
      platform: process.platform,
      homeDir: tmpRoot,
      stateDir: path.join(tmpRoot, 'state'),
      env: {
        PATH: '',
        VIRTUAL_ENV: path.join(tmpRoot, 'active-venv'),
        UV_PROJECT_ENVIRONMENT: path.join(tmpRoot, 'uv-proj-venv'),
        UV_PYTHON_INSTALL_DIR: path.join(tmpRoot, 'uv-py'),
        POETRY_VIRTUALENVS_PATH: path.join(tmpRoot, 'poetry-envs'),
        PYENV_ROOT: path.join(tmpRoot, 'pyenv-root'),
        AG_METER_PYTHON: uvToolPy
      },
      _probeExecutable: async exe => {
        const isBase = exe === uvBasePy || exe === pyenvBasePy;
        return {
          major: 3, minor: 12, version: '3.12.7', executable: exe,
          inVenv: !isBase,
          isConda: false,
          externallyManaged: exe === uvBasePy,
          hasPip: true,
          hasVenv: true,
          hasEnsurepip: true,
          isEmbeddable: false,
          isUvVenv: exe === uvProjectPy,
          packages: {
            matplotlib: exe === venvPy || exe === uvBasePy,
            pillow: exe === venvPy || exe === uvBasePy,
            numpy: exe === venvPy || exe === uvBasePy,
            seaborn: exe === venvPy
          }
        };
      }
    });

    assert.equal(report.ok, true);
    const tier1 = report.environments.filter(e => e.tier === 1);
    const tier2 = report.environments.filter(e => e.tier === 2);
    const tier1Labels = new Set(tier1.map(e => e.tierLabel));
    const tier2Labels = new Set(tier2.map(e => e.tierLabel));
    assert.ok(tier1Labels.has('Virtual Env'), 'must discover active VIRTUAL_ENV in Tier 1');
    assert.ok(tier1Labels.has('uv'), 'must discover UV_PROJECT_ENVIRONMENT in Tier 1');
    assert.ok(tier1Labels.has('Poetry'), 'must discover Poetry virtualenv in Tier 1');
    assert.ok(tier1Labels.has('pyenv-venv'), 'must discover pyenv-virtualenv in Tier 1');
    assert.ok(tier2Labels.has('uv Python'), 'uv managed base Python must be downgraded to Tier 2');
    assert.ok(tier2Labels.has('pyenv'), 'plain pyenv base version must be downgraded to Tier 2');
    assert.equal(report.environments.some(e => e.executable === uvToolPy), false, 'uv/tools must be excluded');
    const uvBaseEnv = tier2.find(e => e.executable === uvBasePy);
    assert.equal(uvBaseEnv.installStrategy, 'managed_venv');
    assert.equal(uvBaseEnv.protectedReason, 'externally_managed');
    assert.equal(report.selected.executable, venvPy, 'ready active VIRTUAL_ENV with most plotting libs ranks first');
    assert.equal(report.selected.isActiveEnv, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Review regression: redirected NTFS Junction config root keeps Anti-Silence & Work-Steps rules working, standalone install fallback works, and marker injection is blocked', async () => {
  const osMod = require('node:os');
  const {
    getAntiSilenceNudgeStatus,
    applyAntiSilenceNudge,
    disableAntiSilenceNudge,
    inspectWorkStepsGeminiMd,
    upsertWorkStepsGeminiMd,
    removeWorkStepsGeminiMd,
    installVisualExplainDeps,
    buildVisualExplainRuleBlock
  } = require('../lib/meter-rehydrate');
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-boost-'));
  try {
    // 1. Marker injection guard in pythonPath
    const injected = buildVisualExplainRuleBlock({ hasPython: true, pythonPath: 'C:\\py\\python.exe --> evil' });
    assert.equal(injected.includes('--> evil'), false);

    // 2. Redirected ~/.gemini config root (Windows NTFS Junction / POSIX dir symlink) must NOT break Anti-Silence or Work-Steps
    const realGemini = path.join(tmpRoot, 'real-gemini');
    const linkedGemini = path.join(tmpRoot, 'linked-gemini');
    const stateDir = path.join(tmpRoot, 'state');
    fs.mkdirSync(realGemini, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    fs.symlinkSync(realGemini, linkedGemini, process.platform === 'win32' ? 'junction' : 'dir');
    const linkedMd = path.join(linkedGemini, 'GEMINI.md');
    fs.writeFileSync(linkedMd, '# Existing User Rule\n', 'utf8');

    const nudgeOpts = {
      configDir: linkedGemini,
      geminiMdPath: linkedMd,
      stateDir,
      _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' })
    };
    const stBefore = getAntiSilenceNudgeStatus(nudgeOpts);
    assert.notEqual(stBefore.status, 'broken', 'redirected junction config root must not fail as unreadable');
    assert.notEqual(stBefore.errorKey, 'rehydrate.err.ruleReadFailed');
    const applied = applyAntiSilenceNudge(nudgeOpts);
    assert.equal(applied.ok, true, `applyAntiSilenceNudge on redirected junction failed: ${JSON.stringify(applied)}`);
    assert.equal(getAntiSilenceNudgeStatus(nudgeOpts).geminiMdManaged, true);
    const disabled = disableAntiSilenceNudge(nudgeOpts);
    assert.equal(disabled.ok, true);
    assert.equal(getAntiSilenceNudgeStatus(nudgeOpts).geminiMdManaged, false);

    const wsUp = upsertWorkStepsGeminiMd(linkedMd);
    assert.equal(wsUp.changed, true);
    assert.equal(inspectWorkStepsGeminiMd(linkedMd).managed, true);
    const wsRm = removeWorkStepsGeminiMd(linkedMd);
    assert.equal(wsRm.changed, true);
    assert.equal(inspectWorkStepsGeminiMd(linkedMd).managed, false);

    // 3. Standalone PR E installVisualExplainDeps must NOT crash with TypeError when meter-file-reveal lacks resolveLocalPathSafe
    const missingPy = path.join(tmpRoot, 'no-such-python.exe');
    const resMissing = await installVisualExplainDeps({ pythonPath: missingPy, packages: ['matplotlib'] });
    assert.equal(resMissing.ok, false);
    assert.notEqual(resMissing.reason, undefined);
    const uncRes = await installVisualExplainDeps({ pythonPath: '\\\\evil-host\\share\\python.exe', packages: ['matplotlib'] });
    assert.equal(uncRes.ok, false);

    // 4. PEP 405 venv symlink preservation: two distinct venvs backed by the same base Python MUST keep distinct
    // identities and NEVER dereference venv/bin/python to base Python during probe deduplication or pip install
    const { resolveVisualPythonIdentity, handleVisualExplainEnv } = require('../lib/meter-rehydrate');
    const baseDir = path.join(tmpRoot, 'base-py');
    const venvA = path.join(tmpRoot, 'proj-a', '.venv');
    const venvB = path.join(tmpRoot, 'proj-b', '.venv');
    const binSub = process.platform === 'win32' ? 'Scripts' : 'bin';
    const pyName = process.platform === 'win32' ? 'python.exe' : 'python';
    fs.mkdirSync(baseDir, { recursive: true });
    fs.mkdirSync(path.join(venvA, binSub), { recursive: true });
    fs.mkdirSync(path.join(venvB, binSub), { recursive: true });
    const baseExe = path.join(baseDir, pyName);
    fs.writeFileSync(baseExe, 'stub', 'utf8');
    fs.writeFileSync(path.join(venvA, 'pyvenv.cfg'), 'home = ' + baseDir + '\n', 'utf8');
    fs.writeFileSync(path.join(venvB, 'pyvenv.cfg'), 'home = ' + baseDir + '\n', 'utf8');
    const venvAExe = path.join(venvA, binSub, pyName);
    const venvBExe = path.join(venvB, binSub, pyName);
    const realBaseExe = fs.realpathSync.native(baseExe);
    const identA = resolveVisualPythonIdentity(venvAExe, { ok: true, inputPath: venvAExe, realPath: realBaseExe });
    const identB = resolveVisualPythonIdentity(venvBExe, { ok: true, inputPath: venvBExe, realPath: realBaseExe });
    assert.equal(identA.ok, true);
    assert.equal(identB.ok, true);
    assert.equal(identA.isVenv, true);
    assert.equal(identB.isVenv, true);
    assert.notEqual(identA.execPath.toLowerCase(), realBaseExe.toLowerCase(), 'venv execPath must NOT collapse to base Python');
    assert.notEqual(identA.dedupPath.toLowerCase(), identB.dedupPath.toLowerCase(), 'two distinct venvs must NOT deduplicate into one');
    // Non-venv alias (no pyvenv.cfg) still collapses cleanly to base realPath
    const aliasDir = path.join(tmpRoot, 'plain-alias');
    fs.mkdirSync(aliasDir, { recursive: true });
    const aliasExe = path.join(aliasDir, pyName);
    const identAlias = resolveVisualPythonIdentity(aliasExe, { ok: true, inputPath: aliasExe, realPath: realBaseExe });
    assert.equal(identAlias.ok, true);
    assert.equal(identAlias.isVenv, false);
    assert.equal(identAlias.dedupPath, realBaseExe);
    // WindowsApps stub resolved behind a symlink MUST still be blocked
    const stubIdent = resolveVisualPythonIdentity(venvAExe, {
      ok: true,
      inputPath: venvAExe,
      realPath: 'C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe'
    }, 'win32');
    assert.equal(stubIdent.ok, false);

    // 5. Fast-path config toggle with saved Python MUST probe only the single saved interpreter (preserving tierLabel)
    // instead of running full multi-env discovery subprocesses on every mode switch
    const cfgOpts = fixture('# Base Notes\n');
    cfgOpts.detectPython = async () => true;
    const savedPy = path.join(tmpRoot, 'fast-venv', binSub, pyName);
    fs.mkdirSync(path.dirname(savedPy), { recursive: true });
    fs.writeFileSync(savedPy, 'stub', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'fast-venv', 'pyvenv.cfg'), 'home = ' + baseDir + '\n', 'utf8');
    const selRes = await handleVisualExplainEnv({ action: 'select', pythonPath: savedPy }, {
      ...cfgOpts,
      _discoverCandidates: async () => [{ executable: savedPy, tier: 1, tierLabel: 'Conda', name: 'conda:plot' }],
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.4', executable: exe,
        packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
      })
    });
    assert.equal(selRes.ok, true);
    let singleProbeCount = 0;
    const toggleRes = await handleVisualExplainConfig({ enabled: true, mode: 'balanced' }, {
      ...cfgOpts,
      _probeExecutable: async exe => {
        singleProbeCount += 1;
        return {
          major: 3, minor: 12, version: '3.12.4', executable: exe,
          packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
        };
      }
    });
    assert.equal(toggleRes.ok, true);
    assert.equal(singleProbeCount, 1, 'mode switch with saved interpreter must probe only the saved interpreter once');
    const finalMd = fs.readFileSync(cfgOpts.geminiMdPath, 'utf8');
    assert.ok(finalMd.includes(savedPy), 'fast-path toggle must preserve saved interpreter path in GEMINI.md');
    assert.ok(finalMd.includes('Conda'), 'fast-path toggle must preserve saved tierLabel in GEMINI.md');

    // 6. Disabling Visual Explain (enabled: false) MUST spawn ZERO Python probes
    let disableProbeCount = 0;
    const disableRes = await handleVisualExplainConfig({ enabled: false, mode: 'balanced' }, {
      ...cfgOpts,
      _probeExecutable: async () => {
        disableProbeCount += 1;
        return null;
      }
    });
    assert.equal(disableRes.ok, true);
    assert.equal(disableProbeCount, 0, 'disabling visual explain must not probe Python interpreters');

    // 7. When previously saved interpreter fails probe (e.g. uninstalled), config toggle MUST fall back to
    // environment discovery so GEMINI.md heals to an available interpreter instead of silently dropping it
    const fallbackPy = path.join(tmpRoot, 'fallback-py', pyName);
    fs.mkdirSync(path.dirname(fallbackPy), { recursive: true });
    fs.writeFileSync(fallbackPy, 'stub', 'utf8');
    const emptyHome = path.join(tmpRoot, 'empty-home');
    fs.mkdirSync(emptyHome, { recursive: true });
    const healRes = await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, {
      ...cfgOpts,
      homeDir: emptyHome,
      userDataDir: emptyHome,
      workspaceDir: emptyHome,
      env: { AG_METER_PYTHON: fallbackPy, PATH: '' },
      _probeExecutable: async exe => {
        if (exe === savedPy) return null; // simulate uninstalled saved interpreter
        return {
          major: 3, minor: 11, version: '3.11.9', executable: exe,
          packages: { matplotlib: true, pillow: true, numpy: false, seaborn: false }
        };
      }
    });
    assert.equal(healRes.ok, true);
    const healedMd = fs.readFileSync(cfgOpts.geminiMdPath, 'utf8');
    assert.ok(healedMd.includes(fallbackPy), 'broken saved interpreter must fall back to discovered Python in GEMINI.md');

    // 8. Symlinked visual-explain-env.json must be rejected safely on read by createGeminiMdGuard
    const prefPath = path.join(path.dirname(cfgOpts.configPath), 'visual-explain-env.json');
    const decoyJson = path.join(tmpRoot, 'decoy-env.json');
    fs.writeFileSync(decoyJson, JSON.stringify({ selectedPythonPath: fallbackPy, selectedTierLabel: 'Decoy' }), 'utf8');
    fs.unlinkSync(prefPath);
    try {
      fs.symlinkSync(decoyJson, prefPath, 'file');
      let symProbeCount = 0;
      const symRes = await handleVisualExplainConfig({ enabled: true, mode: 'balanced' }, {
        ...cfgOpts,
        _probeExecutable: async () => { symProbeCount += 1; return null; }
      });
      assert.equal(symRes.ok, true);
      assert.equal(symProbeCount, 0, 'symlinked visual-explain-env.json must be ignored safely on read');
    } catch (symErr) {
      if (symErr?.code !== 'EPERM' && symErr?.code !== 'EACCES') throw symErr;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('#480: PEP 668 uv base Python creates plugin-managed isolated venv, never passes --break-system-packages, persists selection and updates GEMINI.md', async () => {
  const osMod = require('node:os');
  const {
    VISUAL_EXPLAIN_MANAGED_VENV_MARKER,
    getVisualExplainManagedVenvDir,
    handleVisualExplainEnv,
    handleVisualExplainConfig
  } = require('../lib/meter-rehydrate');
  const opts = fixture('# User Rules\n');
  opts.detectPython = async () => true;
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-pep668-'));
  try {
    const isWin = process.platform === 'win32';
    const uvBaseExe = path.join(tmpRoot, 'uv', 'python', 'cpython-3.13.5', isWin ? 'python.exe' : 'bin/python3');
    fs.mkdirSync(path.dirname(uvBaseExe), { recursive: true });
    fs.writeFileSync(uvBaseExe, 'base-stub', 'utf8');

    const managedDir = getVisualExplainManagedVenvDir(opts);
    const expectedManagedExe = isWin ? path.join(managedDir, 'Scripts', 'python.exe') : path.join(managedDir, 'bin', 'python3');
    const calls = [];
    const installedInManaged = new Set();

    assert.equal((await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, opts)).ok, true);

    const runOpts = {
      ...opts,
      platform: process.platform,
      workspaceDir: tmpRoot,
      env: { PATH: '', UV_PYTHON_INSTALL_DIR: path.join(tmpRoot, 'uv', 'python') },
      _discoverUvBinary: async () => null,
      _execInstall: async (exe, args, spawnOpts) => {
        calls.push({ exe, args, cwd: spawnOpts.cwd, shell: spawnOpts.shell, env: spawnOpts.env });
        assert.equal(spawnOpts.shell, false);
        assert.notEqual(spawnOpts.cwd, tmpRoot, 'install cwd must never be workspaceDir');
        assert.equal(args.includes('--break-system-packages'), false, 'must never pass --break-system-packages');
        assert.equal(args.includes('--system'), false, 'must never pass --system');
        if (args[0] === '-m' && args[1] === 'venv') {
          const targetDir = args[2];
          const pyOut = isWin ? path.join(targetDir, 'Scripts', 'python.exe') : path.join(targetDir, 'bin', 'python3');
          fs.mkdirSync(path.dirname(pyOut), { recursive: true });
          fs.writeFileSync(pyOut, 'venv-stub', 'utf8');
          fs.writeFileSync(path.join(targetDir, 'pyvenv.cfg'), `home = ${path.dirname(uvBaseExe)}\n`, 'utf8');
          return { ok: true, exitCode: 0, logTail: '' };
        }
        if (args[0] === '-m' && args[1] === 'pip' && args[2] === 'install') {
          assert.equal(exe, expectedManagedExe, 'pip install must target managed venv, never uv base Python');
          for (const p of args) if (['matplotlib', 'pillow', 'numpy', 'seaborn'].includes(p)) installedInManaged.add(p);
          return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib pillow numpy' };
        }
        return { ok: false, exitCode: 1, logTail: 'unexpected command' };
      },
      _probeExecutable: async exe => {
        if (exe === uvBaseExe) {
          return {
            major: 3, minor: 13, version: '3.13.5', executable: exe,
            prefix: path.dirname(uvBaseExe),
            inVenv: false, isConda: false, externallyManaged: true,
            hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false, isUvVenv: false,
            packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
          };
        }
        if (exe.toLowerCase() === expectedManagedExe.toLowerCase()) {
          return {
            major: 3, minor: 13, version: '3.13.5', executable: expectedManagedExe,
            prefix: managedDir,
            inVenv: true, isConda: false, externallyManaged: false,
            hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false, isUvVenv: false,
            packages: {
              matplotlib: installedInManaged.has('matplotlib'),
              pillow: installedInManaged.has('pillow'),
              numpy: installedInManaged.has('numpy'),
              seaborn: installedInManaged.has('seaborn')
            }
          };
        }
        return null;
      }
    };

    const res1 = await handleVisualExplainEnv({
      action: 'install',
      pythonPath: uvBaseExe,
      packages: ['matplotlib', 'pillow', 'numpy']
    }, runOpts);

    assert.equal(res1.ok, true, `expected managed venv install to succeed: ${JSON.stringify(res1)}`);
    assert.equal(res1.usedManagedVenv, true);
    assert.equal(res1.managedVenvCreated, true);
    assert.equal(res1.effectivePythonPath.toLowerCase(), expectedManagedExe.toLowerCase());
    assert.equal(res1.basePythonPath, uvBaseExe);
    assert.equal(fs.existsSync(path.join(managedDir, VISUAL_EXPLAIN_MANAGED_VENV_MARKER)), true);
    assert.equal(calls.length, 2, 'should run -m venv then -m pip install');
    assert.equal(calls[0].exe, uvBaseExe);
    assert.deepEqual(calls[0].args, ['-m', 'venv', managedDir]);
    assert.equal(calls[1].exe.toLowerCase(), expectedManagedExe.toLowerCase());
    assert.equal(res1.envReport.selected.isManagedVenv, true);
    assert.equal(res1.envReport.selected.ready, true);
    const mdAfter = fs.readFileSync(opts.geminiMdPath, 'utf8');
    assert.ok(mdAfter.includes(expectedManagedExe), 'GEMINI.md must be updated to point to the managed venv');

    // Second install (optional seaborn) reuses existing managed venv without recreating it
    const res2 = await handleVisualExplainEnv({
      action: 'install',
      pythonPath: uvBaseExe,
      packages: ['seaborn']
    }, runOpts);
    assert.equal(res2.ok, true);
    assert.equal(res2.usedManagedVenv, true);
    assert.equal(res2.managedVenvCreated, false);
    assert.equal(calls.length, 3, 'second install must reuse existing managed venv without rerunning -m venv');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('#480: no-pip venv routes to trusted uv pip (-- separator, no --system), then ensurepip fallback, then structured pip_missing', async () => {
  const { installVisualExplainDeps } = require('../lib/meter-rehydrate');
  const venvExe = process.platform === 'win32' ? 'C:\\venvs\\uv-demo\\Scripts\\python.exe' : '/tmp/uv-demo/bin/python3';
  const trustedUvExe = process.platform === 'win32' ? 'C:\\Users\\demo\\.local\\bin\\uv.exe' : '/usr/local/bin/uv';

  // Case A: no-pip venv + trusted uv -> uv pip install --python <venv> -- <pkgs>
  const installedA = new Set();
  const uvCalls = [];
  const resUv = await installVisualExplainDeps({ pythonPath: venvExe, packages: ['matplotlib', 'pillow'] }, {
    platform: process.platform,
    _discoverUvBinary: async () => ({ ok: true, executable: trustedUvExe, version: '0.6.10' }),
    _execInstall: async (exe, args, opts) => {
      uvCalls.push({ exe, args, opts });
      assert.equal(opts.shell, false);
      assert.equal(args.includes('--system'), false, 'must never pass --system to uv pip');
      for (const p of args) if (['matplotlib', 'pillow', 'numpy', 'seaborn'].includes(p)) installedA.add(p);
      return { ok: true, exitCode: 0, logTail: 'Installed 2 packages' };
    },
    _probeExecutable: async () => ({
      major: 3, minor: 12, version: '3.12.8', executable: venvExe,
      inVenv: true, isConda: false, externallyManaged: false,
      hasPip: false, hasVenv: true, hasEnsurepip: false, isEmbeddable: false, isUvVenv: true,
      packages: { matplotlib: installedA.has('matplotlib'), pillow: installedA.has('pillow'), numpy: true, seaborn: false }
    })
  });
  assert.equal(resUv.ok, true);
  assert.equal(resUv.installerUsed, 'uv_pip');
  assert.equal(uvCalls.length, 1);
  assert.equal(uvCalls[0].exe, trustedUvExe);
  assert.deepEqual(uvCalls[0].args, ['pip', 'install', '--python', venvExe, '--', 'matplotlib', 'pillow']);
  assert.equal(uvCalls[0].opts.env.UV_NO_PROJECT, '1');
  assert.equal(uvCalls[0].opts.env.UV_PYTHON_DOWNLOADS, 'never');

  // Case B: no-pip venv without uv, with ensurepip -> -m ensurepip --upgrade then -m pip install
  const installedB = new Set();
  const ensCalls = [];
  const resEns = await installVisualExplainDeps({ pythonPath: venvExe, packages: ['numpy'] }, {
    platform: process.platform,
    _discoverUvBinary: async () => null,
    _execInstall: async (exe, args) => {
      ensCalls.push({ exe, args });
      if (args[1] === 'pip') installedB.add('numpy');
      return { ok: true, exitCode: 0, logTail: 'ok' };
    },
    _probeExecutable: async () => ({
      major: 3, minor: 12, version: '3.12.8', executable: venvExe,
      inVenv: true, isConda: false, externallyManaged: false,
      hasPip: false, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
      packages: { matplotlib: true, pillow: true, numpy: installedB.has('numpy'), seaborn: false }
    })
  });
  assert.equal(resEns.ok, true);
  assert.equal(resEns.installerUsed, 'ensurepip_pip');
  assert.deepEqual(ensCalls.map(c => c.args.slice(0, 3)), [['-m', 'ensurepip', '--upgrade'], ['-m', 'pip', 'install']]);

  // Case C: no-pip venv without uv and without ensurepip -> structured pip_missing
  const resMiss = await installVisualExplainDeps({ pythonPath: venvExe, packages: ['numpy'] }, {
    platform: process.platform,
    _discoverUvBinary: async () => null,
    _execInstall: async () => { throw new Error('should not spawn installer when neither uv nor ensurepip exists'); },
    _probeExecutable: async () => ({
      major: 3, minor: 12, version: '3.12.8', executable: venvExe,
      inVenv: true, isConda: false, externallyManaged: false,
      hasPip: false, hasVenv: true, hasEnsurepip: false, isEmbeddable: false,
      packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
    })
  });
  assert.equal(resMiss.ok, false);
  assert.equal(resMiss.reason, 'pip_missing');
});

test('#480: Linux missing python3-venv uses trusted uv venv fallback or returns venv_module_missing; Embeddable Python is blocked', async () => {
  const { installVisualExplainDeps, getVisualExplainManagedVenvDir } = require('../lib/meter-rehydrate');
  const opts = fixture();
  const isWin = process.platform === 'win32';
  const baseSysPy = isWin ? 'C:\\SystemPy\\python.exe' : '/usr/bin/python3';
  const trustedUv = isWin ? 'C:\\Tools\\uv.exe' : '/usr/local/bin/uv';

  // Missing venv module + no uv -> venv_module_missing
  const noVenvRes = await installVisualExplainDeps({ pythonPath: baseSysPy, packages: ['matplotlib'] }, {
    ...opts,
    platform: process.platform,
    _discoverUvBinary: async () => null,
    _execInstall: async () => { throw new Error('must not run without venv or uv'); },
    _probeExecutable: async () => ({
      major: 3, minor: 12, version: '3.12.3', executable: baseSysPy,
      inVenv: false, isConda: false, externallyManaged: true,
      hasPip: false, hasVenv: false, hasEnsurepip: false, isEmbeddable: false,
      packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
    })
  });
  assert.equal(noVenvRes.ok, false);
  assert.equal(noVenvRes.reason, 'venv_module_missing');

  // Missing venv module + trusted uv -> uv venv + uv pip install succeeds
  const managedDir = getVisualExplainManagedVenvDir(opts);
  const managedPy = isWin ? path.join(managedDir, 'Scripts', 'python.exe') : path.join(managedDir, 'bin', 'python3');
  const installed = new Set();
  const calls = [];
  const uvVenvRes = await installVisualExplainDeps({ pythonPath: baseSysPy, packages: ['matplotlib'] }, {
    ...opts,
    platform: process.platform,
    env: { ...process.env, uv_no_project: '0', UV_PYTHON_DOWNLOADS: 'automatic' },
    _discoverUvBinary: async () => ({ ok: true, executable: trustedUv, version: '0.4.2' }),
    _execInstall: async (exe, args, spawnOpts) => {
      calls.push({ exe, args, env: spawnOpts?.env });
      if (exe === trustedUv && args[0] === 'venv') {
        fs.mkdirSync(path.dirname(managedPy), { recursive: true });
        fs.writeFileSync(managedPy, 'stub', 'utf8');
        fs.writeFileSync(path.join(managedDir, 'pyvenv.cfg'), `home = ${path.dirname(baseSysPy)}\nuv = 0.4.2\n`, 'utf8');
        return { ok: true, exitCode: 0, logTail: '' };
      }
      if (exe === trustedUv && args[0] === 'pip') {
        installed.add('matplotlib');
        return { ok: true, exitCode: 0, logTail: 'Installed matplotlib' };
      }
      return { ok: false, exitCode: 1, logTail: 'unexpected' };
    },
    _probeExecutable: async exe => {
      if (exe === baseSysPy) {
        return {
          major: 3, minor: 12, version: '3.12.3', executable: baseSysPy,
          inVenv: false, isConda: false, externallyManaged: true,
          hasPip: false, hasVenv: false, hasEnsurepip: false, isEmbeddable: false,
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        };
      }
      return {
        major: 3, minor: 12, version: '3.12.3', executable: managedPy,
        prefix: managedDir, inVenv: true, isConda: false, externallyManaged: false,
        hasPip: false, hasVenv: true, hasEnsurepip: false, isEmbeddable: false, isUvVenv: true,
        packages: { matplotlib: installed.has('matplotlib'), pillow: true, numpy: true, seaborn: false }
      };
    }
  });
  assert.equal(uvVenvRes.ok, true);
  assert.equal(uvVenvRes.usedManagedVenv, true);
  assert.equal(uvVenvRes.installerUsed, 'uv_pip');
  assert.equal(calls[0].exe, trustedUv);
  assert.deepEqual(calls[0].args, ['venv', '--python', baseSysPy, managedDir]);
  assert.equal(calls[0].args.includes('--no-project'), false, 'must avoid version-fragile --no-project CLI flag');
  assert.equal(calls[0].env.UV_NO_PROJECT, '1', 'uv venv must pass UV_NO_PROJECT=1 in env');
  assert.equal(calls[0].env.UV_PYTHON_DOWNLOADS, 'never', 'uv venv must pass UV_PYTHON_DOWNLOADS=never in env');
  assert.equal(Object.keys(calls[0].env).filter(k => k.toUpperCase() === 'UV_NO_PROJECT').length, 1, 'must strip case-variant parent UV_NO_PROJECT');
  assert.equal(Object.keys(calls[0].env).filter(k => k.toUpperCase() === 'UV_PYTHON_DOWNLOADS').length, 1, 'must strip case-variant parent UV_PYTHON_DOWNLOADS');

  // Windows Embeddable Python (._pth) -> blocked with embeddable_python, zero subprocesses
  const embedRes = await installVisualExplainDeps({ pythonPath: 'C:\\runtimes\\python\\python.exe', packages: ['matplotlib'] }, {
    ...opts,
    platform: 'win32',
    _execInstall: async () => { throw new Error('must never install into embeddable Python'); },
    _probeExecutable: async exe => ({
      major: 3, minor: 12, version: '3.12.8', executable: exe,
      inVenv: false, isConda: false, externallyManaged: false,
      hasPip: false, hasVenv: false, hasEnsurepip: false, isEmbeddable: true,
      packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
    })
  });
  assert.equal(embedRes.ok, false);
  assert.equal(embedRes.reason, 'embeddable_python');
});

test('#480: read-only Conda runtime permission_denied triggers automatic managed venv fallback; Windows Conda PATH & env sanitization work', async () => {
  const {
    buildVisualPythonSubprocessEnv,
    installVisualExplainDeps,
    getVisualExplainManagedVenvDir,
    probeVisualExplainEnvironments
  } = require('../lib/meter-rehydrate');

  // 1. Env hygiene + Windows Conda Library\bin injection without duplicate PATH keys
  const sanitized = buildVisualPythonSubprocessEnv({
    Path: 'C:\\Windows\\System32',
    PIP_REQUIRE_VIRTUALENV: 'true',
    pip_user: '1',
    PIP_TARGET: 'C:\\custom-target',
    PIP_BREAK_SYSTEM_PACKAGES: '1',
    PYTHONPATH: 'C:\\evil-site',
    PYTHONHOME: 'C:\\bad-home',
    UV_SYSTEM_PYTHON: 'true',
    HTTPS_PROXY: 'http://127.0.0.1:7897',
    PIP_INDEX_URL: 'https://pypi.tuna.tsinghua.edu.cn/simple',
    SSL_CERT_FILE: 'C:\\certs\\corp.pem'
  }, 'D:\\Conda\\envs\\viz\\python.exe', { isConda: true, inVenv: false, prefix: 'D:\\Conda\\envs\\viz' }, 'win32');

  for (const stripped of ['PIP_REQUIRE_VIRTUALENV', 'pip_user', 'PIP_TARGET', 'PIP_BREAK_SYSTEM_PACKAGES', 'PYTHONPATH', 'PYTHONHOME', 'UV_SYSTEM_PYTHON']) {
    assert.equal(Object.prototype.hasOwnProperty.call(sanitized, stripped), false, `must strip ${stripped}`);
  }
  assert.equal(sanitized.HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(sanitized.PIP_INDEX_URL, 'https://pypi.tuna.tsinghua.edu.cn/simple');
  assert.equal(sanitized.SSL_CERT_FILE, 'C:\\certs\\corp.pem');
  assert.equal(sanitized.CONDA_PREFIX, 'D:\\Conda\\envs\\viz');
  assert.equal(Object.keys(sanitized).filter(k => k.toUpperCase() === 'PATH').length, 1, 'must not create duplicate PATH/Path keys');
  assert.ok(sanitized.Path.startsWith('D:\\Conda\\envs\\viz\\Library\\bin;'), 'must prepend Conda Library\\bin to Path');

  // 2. ProgramData Conda is proactively marked installStrategy=managed_venv (read_only_env)
  const opts = fixture();
  const roProbe = await probeVisualExplainEnvironments({
    ...opts,
    platform: 'win32',
    _discoverCandidates: async () => [
      { executable: 'C:\\ProgramData\\Anaconda3\\python.exe', tier: 1, tierLabel: 'Conda', source: 'conda-root', name: 'conda:base' }
    ],
    _probeExecutable: async exe => ({
      major: 3, minor: 12, version: '3.12.4', executable: exe,
      prefix: 'C:\\ProgramData\\Anaconda3', sitePackages: 'C:\\ProgramData\\Anaconda3\\Lib\\site-packages',
      inVenv: false, isConda: true, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
      packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
    })
  });
  assert.equal(roProbe.selected.installStrategy, 'managed_venv');
  assert.equal(roProbe.selected.protectedReason, 'read_only_env');

  // 3. Runtime PermissionError on a writable-looking Conda falls back to managed venv automatically
  const isWin = process.platform === 'win32';
  const managedDir = getVisualExplainManagedVenvDir(opts);
  const managedPy = isWin ? path.join(managedDir, 'Scripts', 'python.exe') : path.join(managedDir, 'bin', 'python3');
  const roExe = isWin ? 'D:\\ReadOnlyConda\\python.exe' : '/opt/ro-conda/bin/python';
  const installed = new Set();
  const fbRes = await installVisualExplainDeps({ pythonPath: roExe, packages: ['matplotlib'] }, {
    ...opts,
    platform: process.platform,
    _discoverUvBinary: async () => null,
    _execInstall: async (exe, args) => {
      if (exe === roExe && args[1] === 'pip') {
        return { ok: false, exitCode: 1, logTail: 'ERROR: PermissionError: [WinError 5] Access is denied' };
      }
      if (exe === roExe && args[1] === 'venv') {
        fs.mkdirSync(path.dirname(managedPy), { recursive: true });
        fs.writeFileSync(managedPy, 'stub', 'utf8');
        fs.writeFileSync(path.join(managedDir, 'pyvenv.cfg'), 'home = /opt/ro-conda\n', 'utf8');
        return { ok: true, exitCode: 0, logTail: '' };
      }
      if (exe.toLowerCase() === managedPy.toLowerCase() && args[1] === 'pip') {
        installed.add('matplotlib');
        return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib' };
      }
      return { ok: false, exitCode: 1, logTail: 'unexpected' };
    },
    _probeExecutable: async exe => {
      if (exe === roExe) {
        return {
          major: 3, minor: 12, version: '3.12.4', executable: exe,
          inVenv: false, isConda: true, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: false, pillow: true, numpy: true, seaborn: false }
        };
      }
      return {
        major: 3, minor: 12, version: '3.12.4', executable: managedPy,
        prefix: managedDir, inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: installed.has('matplotlib'), pillow: true, numpy: true, seaborn: false }
      };
    }
  });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.usedManagedVenv, true);
  assert.equal(fbRes.effectivePythonPath.toLowerCase(), managedPy.toLowerCase());
});

test('#480 security boundaries: untrusted install target, workspace uv hijack, untrusted managed venv deletion guard, error classifier & log sanitization', async () => {
  const osMod = require('node:os');
  const {
    VISUAL_EXPLAIN_MANAGED_VENV_MARKER,
    handleVisualExplainEnv,
    installVisualExplainDeps,
    getVisualExplainManagedVenvDir,
    validateManagedVenvDirSafe,
    discoverTrustedUvBinary,
    classifyInstallFailure,
    sanitizeInstallErrorDetail,
    sanitizeInstallLogTail,
    probeVisualExplainEnvironments
  } = require('../lib/meter-rehydrate');
  const opts = fixture();
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-sec-'));
  try {
    // Boundary #3: action === 'install' rejects arbitrary pythonPath not in probed/managed list
    let spawned = false;
    const untrustedRes = await handleVisualExplainEnv({
      action: 'install',
      pythonPath: path.join(tmpRoot, 'rogue', 'python.exe'),
      packages: ['matplotlib']
    }, {
      ...opts,
      _discoverCandidates: async () => [
        { executable: path.join(tmpRoot, 'legit', 'python.exe'), tier: 2, tierLabel: 'Local Python', name: 'legit' }
      ],
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.8', executable: exe,
        packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
      }),
      _execInstall: async () => { spawned = true; return { ok: true, exitCode: 0 }; }
    });
    assert.equal(untrustedRes.ok, false);
    assert.equal(untrustedRes.reason, 'untrusted_python');
    assert.equal(spawned, false, 'untrusted pythonPath must never spawn installer');

    // Boundary #4: workspace-local fake uv binary in PATH (and relative '.') must be rejected
    const evilWs = path.join(tmpRoot, 'evil-repo');
    fs.mkdirSync(evilWs, { recursive: true });
    const fakeUv = path.join(evilWs, process.platform === 'win32' ? 'uv.exe' : 'uv');
    if (process.platform === 'win32') {
      fs.writeFileSync(fakeUv, 'fake-uv', 'utf8');
    } else {
      fs.writeFileSync(fakeUv, '#!/bin/sh\necho "uv 0.9.9"\n', 'utf8');
      fs.chmodSync(fakeUv, 0o755);
    }
    const sep = process.platform === 'win32' ? ';' : ':';
    const uvFoundIsolated = await discoverTrustedUvBinary({
      platform: process.platform,
      homeDir: path.join(tmpRoot, 'clean-home'),
      workspaceDir: evilWs,
      skipSystemStandardDirs: true,
      env: { PATH: ['.', evilWs].join(sep), LOCALAPPDATA: path.join(tmpRoot, 'clean-local') }
    });
    assert.equal(uvFoundIsolated, null, 'workspace-local or relative PATH uv binary must never be trusted');
    const uvFoundWithHost = await discoverTrustedUvBinary({
      platform: process.platform,
      homeDir: path.join(tmpRoot, 'clean-home'),
      workspaceDir: evilWs,
      env: { PATH: ['.', evilWs].join(sep), LOCALAPPDATA: path.join(tmpRoot, 'clean-local') }
    });
    if (uvFoundWithHost) {
      const evilReal = fs.realpathSync(evilWs).toLowerCase();
      assert.equal(
        String(uvFoundWithHost.executable || '').toLowerCase().startsWith(evilReal),
        false,
        'even when host system uv exists, workspace-local uv must never be chosen'
      );
    }

    // Boundary #6: non-empty managed venv directory WITHOUT marker must never be deleted or overwritten
    const managedDir = getVisualExplainManagedVenvDir(opts);
    fs.mkdirSync(managedDir, { recursive: true });
    const sentinel = path.join(managedDir, 'user-important-file.txt');
    fs.writeFileSync(sentinel, 'do-not-delete', 'utf8');
    const vCheck = validateManagedVenvDirSafe(managedDir, opts);
    assert.equal(vCheck.ok, false);
    assert.equal(vCheck.reason, 'managed_venv_untrusted');

    const hostBasePy = process.platform === 'win32' ? 'C:\\Python312\\python.exe' : '/usr/bin/python3';
    const blockedManaged = await installVisualExplainDeps({ pythonPath: hostBasePy, packages: ['matplotlib'] }, {
      ...opts,
      platform: process.platform,
      _discoverUvBinary: async () => null,
      _execInstall: async () => { throw new Error('must not execute against untrusted managed dir'); },
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.3', executable: exe,
        inVenv: false, isConda: false, externallyManaged: true,
        hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
      })
    });
    assert.equal(blockedManaged.ok, false);
    assert.equal(blockedManaged.reason, 'managed_venv_untrusted');
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'do-not-delete', 'unmarked user file must remain untouched');

    // Boundary #6b: symlink/junction at managed venv path must be rejected without touching target
    fs.rmSync(managedDir, { recursive: true, force: true });
    const externalDir = path.join(tmpRoot, 'external-important');
    fs.mkdirSync(externalDir, { recursive: true });
    fs.writeFileSync(path.join(externalDir, 'keep.txt'), 'safe', 'utf8');
    fs.writeFileSync(path.join(externalDir, VISUAL_EXPLAIN_MANAGED_VENV_MARKER), JSON.stringify({
      managedBy: 'antigravity-context-viewer', purpose: 'visual-explain'
    }), 'utf8');
    fs.symlinkSync(externalDir, managedDir, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(validateManagedVenvDirSafe(managedDir, opts).ok, false, 'symlink/junction managed venv dir must be rejected');
    assert.equal(fs.readFileSync(path.join(externalDir, 'keep.txt'), 'utf8'), 'safe');

    // Ranking #8: managed plugin venv ranks ahead of unready project-locked Poetry venv
    const rankReport = await probeVisualExplainEnvironments({
      ...opts,
      platform: 'win32',
      _discoverCandidates: async () => [
        { executable: 'C:\\poetry\\app-venv\\Scripts\\python.exe', tier: 1, tierLabel: 'Poetry', source: 'poetry-venv', isProjectLocked: true, name: 'poetry:app' },
        { executable: 'C:\\acv\\visual-explain-venv\\Scripts\\python.exe', tier: 1, tierLabel: 'Plugin Venv', source: 'plugin-venv', isManagedVenv: true, name: 'acv:visual-explain' }
      ],
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.8', executable: exe,
        inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
      })
    });
    assert.equal(rankReport.selected.isManagedVenv, true, 'unready managed plugin venv should rank ahead of unready project-locked Poetry venv');
    assert.equal(rankReport.environments[1].projectLocked, true);

    // Boundary #8: structured error classifier & credential/path sanitization
    assert.equal(classifyInstallFailure(124, ''), 'install_timeout');
    assert.equal(classifyInstallFailure(1, 'error: externally-managed-environment'), 'externally_managed');
    assert.equal(classifyInstallFailure(1, 'No module named pip'), 'pip_missing');
    assert.equal(classifyInstallFailure(1, 'ensurepip is not available on Debian/Ubuntu; install python3-venv'), 'venv_module_missing');
    assert.equal(classifyInstallFailure(1, 'PermissionError: [WinError 5] Access is denied'), 'permission_denied');
    assert.equal(classifyInstallFailure(1, 'ImportError: DLL load failed while importing _ssl'), 'ssl_error');
    assert.equal(classifyInstallFailure(1, 'Could not find a version that satisfies the requirement'), 'network_error');

    const leakyLog = `ERROR: Could not fetch https://alice:SuperSecret99@pypi.internal.corp/simple?token=abc12345\nAuthorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret\nFile "C:\\Users\\Alice\\project\\app.py", line 1`;
    const cleanTail = sanitizeInstallLogTail(leakyLog, { homeDir: 'C:\\Users\\Alice' });
    const cleanDetail = sanitizeInstallErrorDetail(leakyLog, { homeDir: 'C:\\Users\\Alice' });
    for (const leaked of ['SuperSecret99', 'abc12345', 'eyJhbGciOiJIUzI1NiJ9', 'Alice']) {
      assert.equal(cleanTail.includes(leaked), false, `logTail must redact ${leaked}`);
      assert.equal(cleanDetail.includes(leaked), false, `errorDetail must redact ${leaked}`);
    }
    assert.ok(cleanDetail.length <= 240);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('#480 UI rendering: protected base Python shows managed-venv CTA, embeddable disables install button, managed venv shows accent pill', () => {
  const vm = require('node:vm');
  const { JSDOM } = (() => {
    try { return require('jsdom'); } catch { return {}; }
  })();
  // Lightweight DOM harness compatible with zero-dependency test environment
  const makeEl = (tag, id = '') => {
    const attrs = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      title: '',
      className: '',
      textContent: '',
      value: '',
      dataset: {},
      children: [],
      style: {},
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { el.children.push(c); return c; },
      replaceChildren(...nodes) { el.children = [...nodes]; },
      querySelectorAll() { return []; },
      querySelector() { return null; }
    };
    return el;
  };
  const byIdMap = new Map();
  const reg = (id, tag = 'div') => { const e = makeEl(tag, id); byIdMap.set(id, e); return e; };
  reg('ag-ns-root', 'section');
  const visualCard = reg('ag-ns-row-visual-explain');
  reg('ag-ns-visual-badge', 'span');
  reg('ag-ns-visual-python', 'span');
  reg('ag-ns-visual-mode-help');
  reg('ag-ns-visual-media-hint', 'span');
  reg('ag-ns-visual-feedback');
  reg('ag-ns-visual-sync', 'button');
  reg('ag-ns-visual-env-box');
  const tierPill = reg('ag-ns-visual-env-tier', 'span');
  reg('ag-ns-visual-env-select', 'select');
  reg('ag-ns-visual-env-select-row');
  reg('ag-ns-visual-reprobe', 'button');
  const depsBox = reg('ag-ns-visual-deps-pills');
  const installBtn = reg('ag-ns-visual-install-deps', 'button');
  const envMsg = reg('ag-ns-visual-env-msg');

  const doc = {
    createElement: tag => makeEl(tag),
    getElementById: id => byIdMap.get(id) || null
  };
  depsBox.ownerDocument = doc;
  const sr = {
    getElementById: id => byIdMap.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    host: null
  };

  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/context-settings-ui.js'), 'utf8');
  const ctx = {
    window: {},
    document: doc,
    globalThis: {},
    console,
    setTimeout,
    clearTimeout,
    MutationObserver: function () { return { observe() {}, disconnect() {} }; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(src + '\n;globalThis.__AG_SETTINGS_UI_EXPORTS__ = { renderContextSettingsUI };', ctx);
  const ui = ctx.__AG_SETTINGS_UI_EXPORTS__;
  assert.equal(typeof ui?.renderContextSettingsUI, 'function');

  // 1. Protected uv base Python -> button shows installIntoManagedVenv, pill shows tierBaseProtected
  ui.renderContextSettingsUI(sr, {
    t: k => k,
    settings: { displayMode: 'full', activeTheme: 'dark', visualExplainEnabled: true, visualExplainMode: 'lite' },
    status: {
      visualExplain: { hasPython: true, disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{
          executable: 'C:\\uv\\python\\cpython-3.13\\python.exe',
          name: 'uv:cpython-3.13',
          tier: 2,
          tierLabel: 'uv Python',
          version: '3.13.5',
          installStrategy: 'managed_venv',
          externallyManaged: true,
          missingCore: ['matplotlib', 'pillow', 'numpy'],
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        }],
        message: 'hint-managed',
        tone: 'warn'
      }
    }
  });
  assert.equal(installBtn.hidden, false);
  assert.equal(installBtn.disabled, false);
  assert.equal(installBtn.textContent, 'visualExplain.installIntoManagedVenv');
  assert.ok(tierPill.textContent.includes('3.13.5'), 'protected base tier pill should preserve Python version');
  assert.ok(tierPill.textContent.includes('visualExplain.tierBaseProtected'));
  assert.ok(tierPill.className.includes('is-warn'));

  // 2. Embeddable Python -> install button disabled, tierPill shows tierEmbeddable
  ui.renderContextSettingsUI(sr, {
    t: k => k,
    settings: { displayMode: 'full', activeTheme: 'dark', visualExplainEnabled: true, visualExplainMode: 'lite' },
    status: {
      visualExplain: { hasPython: true, disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{
          executable: 'C:\\runtimes\\python\\python.exe',
          name: 'Antigravity Python',
          tier: 3,
          tierLabel: 'Antigravity Bundled',
          version: '3.12.8',
          installStrategy: 'unsupported',
          isEmbeddable: true,
          missingCore: ['matplotlib', 'pillow', 'numpy'],
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        }],
        message: 'hint-embed',
        tone: 'warn'
      }
    }
  });
  assert.equal(installBtn.hidden, false);
  assert.equal(installBtn.disabled, true, 'embeddable runtime must disable install button');
  assert.ok(tierPill.textContent.includes('visualExplain.tierEmbeddable'));
  assert.equal(envMsg.textContent, 'hint-embed');

  // 3. Managed Plugin Venv ready -> accent pill & hidden install button
  ui.renderContextSettingsUI(sr, {
    t: k => k,
    settings: { displayMode: 'full', activeTheme: 'dark', visualExplainEnabled: true, visualExplainMode: 'lite' },
    status: {
      visualExplain: { hasPython: true, disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{
          executable: 'C:\\runtimes\\visual-explain-venv\\Scripts\\python.exe',
          name: 'acv:visual-explain',
          tier: 1,
          tierLabel: 'Plugin Venv',
          version: '3.13.5',
          isManagedVenv: true,
          installStrategy: 'direct',
          missingCore: [],
          packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
        }],
        message: 'ready',
        tone: 'ok'
      }
    }
  });
  assert.equal(installBtn.hidden, true);
  assert.ok(tierPill.textContent.includes('visualExplain.tierManagedVenv'));
  assert.ok(tierPill.className.includes('is-accent'));

  // 4. Language switch updates managed-venv <select> option label cleanly
  const envSelEl = byIdMap.get('ag-ns-visual-env-select');
  ui.renderContextSettingsUI(sr, {
    t: k => (k === 'visualExplain.tierManagedVenv' ? '独立绘图环境' : k),
    settings: { displayMode: 'full', activeTheme: 'dark', visualExplainEnabled: true, visualExplainMode: 'lite' },
    status: {
      visualExplain: { hasPython: true, disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{
          executable: 'C:\\runtimes\\visual-explain-venv\\Scripts\\python.exe',
          name: 'acv:visual-explain',
          tier: 1,
          tierLabel: 'Plugin Venv',
          version: '3.13.5',
          isManagedVenv: true,
          installStrategy: 'direct',
          missingCore: [],
          packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
        }],
        message: 'ready',
        tone: 'ok'
      }
    }
  });
  assert.ok(envSelEl.children[0].textContent.startsWith('独立绘图环境'));
  ui.renderContextSettingsUI(sr, {
    t: k => (k === 'visualExplain.tierManagedVenv' ? 'Managed plotting venv' : k),
    settings: { displayMode: 'full', activeTheme: 'dark', visualExplainEnabled: true, visualExplainMode: 'lite' },
    status: {
      visualExplain: { hasPython: true, disabled: false, message: '' },
      visualExplainEnv: {
        supported: true,
        environments: [{
          executable: 'C:\\runtimes\\visual-explain-venv\\Scripts\\python.exe',
          name: 'acv:visual-explain',
          tier: 1,
          tierLabel: 'Plugin Venv',
          version: '3.13.5',
          isManagedVenv: true,
          installStrategy: 'direct',
          missingCore: [],
          packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
        }],
        message: 'ready',
        tone: 'ok'
      }
    }
  });
  assert.ok(envSelEl.children[0].textContent.startsWith('Managed plotting venv'), 'language switch must refresh managed-venv option label');
  void JSDOM;
  void visualCard;
});

test('built renderer (#480): protected uv base Python shows managed-venv CTA, surfaces structured install error detail, and switches on managed-venv install success', { timeout: 35000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir, function setup() {
    window.envCalls = [];
    const uvBase = {
      id: 'c:\\uv\\cpython-3.13\\python.exe',
      name: 'uv:cpython-3.13.5',
      tier: 2,
      tierLabel: 'uv Python',
      source: 'uv-python',
      executable: 'C:\\uv\\cpython-3.13\\python.exe',
      version: '3.13.5',
      minor: 13,
      inVenv: false,
      isConda: false,
      externallyManaged: true,
      hasPip: true,
      hasVenv: true,
      hasEnsurepip: true,
      isEmbeddable: false,
      installStrategy: 'managed_venv',
      protectedReason: 'externally_managed',
      packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false },
      installedPackages: [],
      missingCore: ['matplotlib', 'pillow', 'numpy'],
      ready: false
    };
    const managedReady = {
      id: 'c:\\acv\\visual-explain-venv\\scripts\\python.exe',
      name: 'acv:visual-explain',
      tier: 1,
      tierLabel: 'Plugin Venv',
      source: 'plugin-venv',
      isManagedVenv: true,
      executable: 'C:\\acv\\visual-explain-venv\\Scripts\\python.exe',
      version: '3.13.5',
      minor: 13,
      inVenv: true,
      isConda: false,
      externallyManaged: false,
      hasPip: true,
      hasVenv: true,
      hasEnsurepip: true,
      isEmbeddable: false,
      installStrategy: 'direct',
      protectedReason: '',
      packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false },
      installedPackages: ['matplotlib', 'pillow', 'numpy'],
      missingCore: [],
      ready: true
    };
    let installAttempt = 0;
    window.contextMeterAPI.visualExplainConfig = async () => ({ ok: true, enabled: true, mode: 'lite', hasPython: true });
    window.contextMeterAPI.visualExplainEnv = async payload => {
      window.envCalls.push(payload);
      if (payload?.action === 'install') {
        installAttempt += 1;
        if (installAttempt === 1) {
          return {
            ok: false,
            reason: 'pip_missing',
            errorDetail: 'No module named pip',
            envReport: { ok: true, hasPython: true, environments: [uvBase], selected: uvBase }
          };
        }
        return {
          ok: true,
          usedManagedVenv: true,
          managedVenvCreated: true,
          effectivePythonPath: managedReady.executable,
          envReport: { ok: true, hasPython: true, environments: [managedReady, uvBase], selected: managedReady }
        };
      }
      return { ok: true, hasPython: true, environments: [uvBase], selected: uvBase };
    };
  });
  if (!page) return;
  const { evaluate, click, waitFor } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-kernel")');
  await evaluate('window.uiRoot=document.getElementById("ag-cm-host-settings-page").shadowRoot;'
    + 'window.byId=id=>uiRoot.getElementById("ag-ns-"+id);'
    + 'window.installBtn=byId("visual-install-deps");'
    + 'window.tierPill=byId("visual-env-tier");'
    + 'window.envMsg=byId("visual-env-msg");'
    + 'byId("flat-tab-kernel").click()');
  await waitFor('!installBtn.hidden && !installBtn.disabled && envCalls.some(c => c.action === "probe")');
  assert.match(await evaluate('installBtn.textContent'), /独立绘图环境/);
  assert.match(await evaluate('tierPill.textContent'), /受保护基础环境/);
  assert.match(await evaluate('envMsg.textContent'), /不会改动原环境/);

  // 1st click: structured error + sanitized errorDetail displayed instead of opaque install_failed
  await click('installBtn');
  await waitFor('envMsg.dataset.tone === "error" && !installBtn.disabled');
  const errText = await evaluate('envMsg.textContent');
  assert.match(errText, /缺少 pip/);
  assert.match(errText, /No module named pip/);

  // 2nd click: managed venv creation & install succeeds and switches UI automatically
  await click('installBtn');
  await waitFor('envMsg.dataset.tone === "ok" && installBtn.hidden');
  assert.match(await evaluate('envMsg.textContent'), /独立绘图虚拟环境/);
  assert.match(await evaluate('tierPill.textContent'), /独立绘图环境/);
});

test('#480 real Python probe: verifies live PEP 668 semantics on base Python vs isolated venv (read-only on host Python)', async () => {
  const { probeVisualExplainEnvironments } = require('../lib/meter-rehydrate');
  const cp = require('node:child_process');
  const osMod = require('node:os');
  // Find a real host Python 3 (prefer uv-managed Python if present to exercise real PEP 668 detection)
  const candidates = [];
  if (process.platform === 'win32' && process.env.APPDATA) {
    const uvPyRoot = path.join(process.env.APPDATA, 'uv', 'python');
    if (fs.existsSync(uvPyRoot)) {
      for (const ent of fs.readdirSync(uvPyRoot, { withFileTypes: true })) {
        if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
        const exe = path.join(uvPyRoot, ent.name, 'python.exe');
        if (fs.existsSync(exe)) candidates.push({ exe, isUvBase: true });
      }
    }
  }
  const probeWhich = cp.spawnSync(process.platform === 'win32' ? 'where' : 'which', [process.platform === 'win32' ? 'python' : 'python3'], { encoding: 'utf8', windowsHide: true });
  if (probeWhich.status === 0) {
    for (const line of String(probeWhich.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      if (!/WindowsApps/i.test(line) && fs.existsSync(line)) candidates.push({ exe: line, isUvBase: false });
    }
  }
  if (!candidates.length) return; // Host without Python 3 skips live subprocess check

  const target = candidates[0];
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-real-'));
  try {
    const liveReport = await probeVisualExplainEnvironments({
      stateDir: path.join(tmpRoot, 'state'),
      _discoverCandidates: async () => [{
        executable: target.exe,
        tier: 2,
        tierLabel: target.isUvBase ? 'uv Python' : 'Local Python',
        source: target.isUvBase ? 'uv-python' : 'path',
        name: target.isUvBase ? 'uv:real' : 'real-python'
      }]
    });
    assert.equal(liveReport.ok, true);
    assert.equal(liveReport.environments.length, 1);
    const baseEnv = liveReport.environments[0];
    assert.equal(baseEnv.inVenv, false);
    assert.equal(baseEnv.tier, 2);
    assert.equal(baseEnv.installStrategy, 'managed_venv');
    if (target.isUvBase) {
      assert.equal(baseEnv.externallyManaged, true, 'real uv-managed Python must report externallyManaged=true');
      assert.equal(baseEnv.protectedReason, 'externally_managed');
    }

    // Create a real isolated venv in tmpRoot (--without-pip for speed & offline determinism) and verify PEP 668 semantics
    if (baseEnv.hasVenv) {
      const venvDir = path.join(tmpRoot, 'isolated-venv');
      const mk = cp.spawnSync(target.exe, ['-m', 'venv', '--without-pip', venvDir], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      assert.equal(mk.status, 0, `real venv creation failed: ${mk.stderr}`);
      const venvPy = process.platform === 'win32'
        ? path.join(venvDir, 'Scripts', 'python.exe')
        : path.join(venvDir, 'bin', 'python3');
      const venvReport = await probeVisualExplainEnvironments({
        stateDir: path.join(tmpRoot, 'state'),
        _discoverCandidates: async () => [{
          executable: venvPy,
          tier: 1,
          tierLabel: 'Virtual Env',
          source: 'venv-active',
          name: 'venv:isolated'
        }]
      });
      assert.equal(venvReport.ok, true);
      assert.equal(venvReport.environments.length, 1);
      const venvEnv = venvReport.environments[0];
      assert.equal(venvEnv.inVenv, true, 'real created venv must report inVenv=true');
      assert.equal(venvEnv.externallyManaged, false, 'venv derived from PEP 668 base must NOT inherit externallyManaged=true');
      assert.equal(venvEnv.hasPip, false, '--without-pip venv must report hasPip=false');
      assert.equal(venvEnv.installStrategy, 'direct');
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('#480 hardening regressions: junction managed venv blocked in probe & install, child symlink blocked, empty-dir retry cleans partial artifacts, read-only ProgramData isolated, stale env stripped, Conda-backed venv SSL path injected, uv-only host retains hasPython=true', async () => {
  const osMod = require('node:os');
  const {
    VISUAL_EXPLAIN_MANAGED_VENV_MARKER,
    getVisualExplainManagedVenvDir,
    validateManagedVenvDirSafe,
    buildVisualPythonSubprocessEnv,
    discoverTrustedUvBinary,
    probeVisualExplainEnvironments,
    installVisualExplainDeps,
    handleVisualExplainEnv,
    handleVisualExplainConfig
  } = require('../lib/meter-rehydrate');
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-hard-'));
  try {
    const isWin = process.platform === 'win32';
    const binSub = isWin ? 'Scripts' : 'bin';
    const pyName = isWin ? 'python.exe' : 'python3';

    // 1. Junction/symlink at managedVenvDir must be rejected by BOTH probe discovery AND handleVisualExplainEnv install fallback
    const case1Home = path.join(tmpRoot, 'c1-home');
    const case1State = path.join(tmpRoot, 'c1-state');
    const evilTarget = path.join(tmpRoot, 'c1-evil');
    fs.mkdirSync(path.join(evilTarget, binSub), { recursive: true });
    fs.mkdirSync(case1Home, { recursive: true });
    fs.mkdirSync(case1State, { recursive: true });
    fs.writeFileSync(path.join(evilTarget, binSub, pyName), 'evil', 'utf8');
    fs.writeFileSync(path.join(evilTarget, 'pyvenv.cfg'), 'home = /tmp\n', 'utf8');
    fs.writeFileSync(path.join(evilTarget, VISUAL_EXPLAIN_MANAGED_VENV_MARKER), JSON.stringify({
      managedBy: 'antigravity-context-viewer', purpose: 'visual-explain'
    }), 'utf8');
    const managedDir1 = getVisualExplainManagedVenvDir({ homeDir: case1Home, stateDir: case1State });
    fs.mkdirSync(path.dirname(managedDir1), { recursive: true });
    fs.symlinkSync(evilTarget, managedDir1, isWin ? 'junction' : 'dir');

    const probed1 = await probeVisualExplainEnvironments({
      homeDir: case1Home, stateDir: case1State, env: { PATH: '' },
      _probeExecutable: async exe => ({
        major: 3, minor: 13, version: '3.13.5', executable: exe,
        inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
      })
    });
    assert.equal(probed1.environments.some(e => e.source === 'plugin-venv'), false, 'junction managed venv must never be discovered');

    let spawnedEvil = false;
    const installEvil = await handleVisualExplainEnv({
      action: 'install',
      pythonPath: path.join(managedDir1, binSub, pyName),
      packages: ['matplotlib']
    }, {
      homeDir: case1Home, stateDir: case1State,
      _discoverCandidates: async () => [],
      _execInstall: async () => { spawnedEvil = true; return { ok: true, exitCode: 0 }; },
      _probeExecutable: async () => null
    });
    assert.equal(installEvil.ok, false);
    assert.equal(installEvil.reason, 'untrusted_python');
    assert.equal(spawnedEvil, false, 'junction managed venv must never be trusted by install fallback');

    // 1b. Internal child symlink/junction at managedVenvDir/Scripts (or bin) must fail validateManagedVenvDirSafe
    const case1bHome = path.join(tmpRoot, 'c1b-home');
    const case1bState = path.join(tmpRoot, 'c1b-state');
    const managedDir1b = getVisualExplainManagedVenvDir({ homeDir: case1bHome, stateDir: case1bState });
    const extBin = path.join(tmpRoot, 'c1b-ext-bin');
    fs.mkdirSync(managedDir1b, { recursive: true });
    fs.mkdirSync(extBin, { recursive: true });
    fs.writeFileSync(path.join(managedDir1b, VISUAL_EXPLAIN_MANAGED_VENV_MARKER), JSON.stringify({
      managedBy: 'antigravity-context-viewer', purpose: 'visual-explain'
    }), 'utf8');
    fs.symlinkSync(extBin, path.join(managedDir1b, binSub), isWin ? 'junction' : 'dir');
    assert.equal(validateManagedVenvDirSafe(managedDir1b, { homeDir: case1bHome, stateDir: case1bState }).ok, false);

    // 2. Pre-existing empty managedVenvDir + attempt 1 (-m venv) partial failure -> cleans partial files and succeeds via uv venv fallback
    const opts2 = fixture();
    const managedDir2 = getVisualExplainManagedVenvDir(opts2);
    const managedPy2 = path.join(managedDir2, binSub, pyName);
    fs.mkdirSync(managedDir2, { recursive: true }); // empty existing dir
    const calls2 = [];
    const installed2 = new Set();
    const uvBase2 = isWin ? 'C:\\uv\\python\\cpython-3.13\\python.exe' : '/home/u/.local/share/uv/python/cpython-3.13/bin/python3';
    const trustedUv2 = isWin ? 'C:\\Tools\\uv.exe' : '/usr/local/bin/uv';
    const res2 = await installVisualExplainDeps({ pythonPath: uvBase2, packages: ['matplotlib'] }, {
      ...opts2,
      platform: process.platform,
      _discoverUvBinary: async () => ({ ok: true, executable: trustedUv2, version: '0.6.10' }),
      _probeExecutable: async exe => {
        if (exe === uvBase2) {
          return {
            major: 3, minor: 13, version: '3.13.5', executable: exe,
            inVenv: false, isConda: false, externallyManaged: true,
            hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
            packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
          };
        }
        return {
          major: 3, minor: 13, version: '3.13.5', executable: managedPy2, prefix: managedDir2,
          inVenv: true, isConda: false, externallyManaged: false,
          hasPip: false, hasVenv: true, hasEnsurepip: false, isEmbeddable: false, isUvVenv: true,
          packages: { matplotlib: installed2.has('matplotlib'), pillow: true, numpy: true, seaborn: false }
        };
      },
      _execInstall: async (exe, args) => {
        calls2.push({ exe, args });
        if (calls2.length === 1) {
          assert.equal(exe, uvBase2, 'when base hasVenv && hasEnsurepip, native -m venv should run first');
          fs.writeFileSync(path.join(managedDir2, 'pyvenv.cfg'), 'partial-broken\n', 'utf8');
          return { ok: false, exitCode: 1, logTail: 'ensurepip failed partially' };
        }
        if (exe === trustedUv2 && args[0] === 'venv') {
          fs.mkdirSync(path.dirname(managedPy2), { recursive: true });
          fs.writeFileSync(managedPy2, 'stub', 'utf8');
          fs.writeFileSync(path.join(managedDir2, 'pyvenv.cfg'), 'home = /uv\nuv = 0.6.10\n', 'utf8');
          return { ok: true, exitCode: 0, logTail: '' };
        }
        if (exe === trustedUv2 && args[0] === 'pip') {
          installed2.add('matplotlib');
          return { ok: true, exitCode: 0, logTail: 'Installed matplotlib' };
        }
        return { ok: false, exitCode: 1, logTail: 'unexpected' };
      }
    });
    assert.equal(res2.ok, true, `expected empty-dir fallback to succeed: ${JSON.stringify(res2)}`);
    assert.equal(res2.usedManagedVenv, true);
    assert.equal(calls2.length, 3, 'should attempt -m venv -> clean partial -> uv venv -> uv pip');

    // 3. Read-only system Conda (ProgramData on Windows; /Library or /usr on POSIX) must route into
    //    managed venv on the real host platform even without trustedEnvironment override
    const opts3 = fixture();
    const managedDir3 = getVisualExplainManagedVenvDir(opts3);
    const managedPy3 = path.join(managedDir3, binSub, pyName);
    const roCondaPrefix3 = isWin
      ? 'C:\\ProgramData\\Anaconda3'
      : (process.platform === 'darwin' ? '/Library/Anaconda3' : '/usr/local/anaconda3');
    const roCondaPy3 = isWin
      ? `${roCondaPrefix3}\\python.exe`
      : `${roCondaPrefix3}/bin/python3`;
    const roCondaSite3 = isWin
      ? `${roCondaPrefix3}\\Lib\\site-packages`
      : `${roCondaPrefix3}/lib/python3.12/site-packages`;
    const installed3 = new Set();
    const calls3 = [];
    const res3 = await installVisualExplainDeps({ pythonPath: roCondaPy3, packages: ['matplotlib'] }, {
      ...opts3,
      platform: process.platform,
      _discoverUvBinary: async () => null,
      _probeExecutable: async exe => {
        if (exe === roCondaPy3) {
          return {
            major: 3, minor: 12, version: '3.12.4', executable: exe,
            prefix: roCondaPrefix3, sitePackages: roCondaSite3,
            inVenv: false, isConda: true, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
            packages: { matplotlib: false, pillow: true, numpy: true, seaborn: false }
          };
        }
        return {
          major: 3, minor: 12, version: '3.12.4', executable: managedPy3,
          prefix: managedDir3, basePrefix: roCondaPrefix3, baseIsConda: true,
          inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: installed3.has('matplotlib'), pillow: true, numpy: true, seaborn: false }
        };
      },
      _execInstall: async (exe, args) => {
        calls3.push({ exe, args });
        if (args[1] === 'venv') {
          fs.mkdirSync(path.dirname(managedPy3), { recursive: true });
          fs.writeFileSync(managedPy3, 'stub', 'utf8');
          fs.writeFileSync(path.join(managedDir3, 'pyvenv.cfg'), `home = ${roCondaPrefix3}\n`, 'utf8');
          return { ok: true, exitCode: 0, logTail: '' };
        }
        if (args[1] === 'pip') {
          installed3.add('matplotlib');
          return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib' };
        }
        return { ok: false, exitCode: 1, logTail: 'unexpected' };
      }
    });
    assert.equal(res3.ok, true, `read-only system Conda fallback must succeed: ${JSON.stringify(res3)}`);
    assert.equal(res3.usedManagedVenv, true, 'read-only system Conda must isolate into managed venv');
    assert.equal(calls3[0].args[1], 'venv');

    // 4. Stale parent VIRTUAL_ENV / CONDA_PREFIX / UV_PYTHON / UV_PROJECT_ENVIRONMENT stripped,
    //    and Windows Conda-backed venv gets basePrefix\Library\bin appended after venv Scripts
    const condaEnv = buildVisualPythonSubprocessEnv({
      VIRTUAL_ENV: 'C:\\Stale\\OtherVenv',
      CONDA_PREFIX: 'C:\\Stale\\OtherConda',
      CONDA_DEFAULT_ENV: 'stale',
      UV_PYTHON: '3.9',
      UV_PROJECT_ENVIRONMENT: 'C:\\Stale\\ProjVenv',
      UV_VIRTUAL_ENV: 'C:\\Stale\\UvVenv',
      Path: 'C:\\Windows\\System32'
    }, 'D:\\MyConda\\python.exe', { isConda: true, inVenv: false, prefix: 'D:\\MyConda' }, 'win32');
    assert.equal(condaEnv.VIRTUAL_ENV, undefined);
    assert.equal(condaEnv.CONDA_PREFIX, 'D:\\MyConda');
    assert.equal(condaEnv.CONDA_DEFAULT_ENV, undefined);
    assert.equal(condaEnv.UV_PYTHON, undefined);
    assert.equal(condaEnv.UV_PROJECT_ENVIRONMENT, undefined);
    assert.equal(condaEnv.UV_VIRTUAL_ENV, undefined);

    const condaBackedVenvEnv = buildVisualPythonSubprocessEnv({
      CONDA_PREFIX: 'C:\\Stale\\OtherConda',
      Path: 'C:\\Windows\\System32'
    }, 'C:\\acv\\visual-explain-venv\\Scripts\\python.exe', {
      inVenv: true, isConda: false, baseIsConda: true,
      prefix: 'C:\\acv\\visual-explain-venv', basePrefix: 'D:\\Anaconda3'
    }, 'win32');
    assert.equal(condaBackedVenvEnv.VIRTUAL_ENV, 'C:\\acv\\visual-explain-venv');
    assert.equal(condaBackedVenvEnv.CONDA_PREFIX, undefined);
    const pathParts = condaBackedVenvEnv.Path.split(';');
    assert.equal(pathParts[0], 'C:\\acv\\visual-explain-venv\\Scripts');
    assert.ok(pathParts.includes('D:\\Anaconda3\\Library\\bin'), 'Conda-backed venv must include base Library\\bin for _ssl DLLs');

    // 5. uv-only host (detectPython returns false, no global PATH python) with saved/managed venv still reports hasPython=true
    const opts5 = fixture('# User Rules\n');
    const managedDir5 = getVisualExplainManagedVenvDir(opts5);
    const managedPy5 = path.join(managedDir5, binSub, pyName);
    fs.mkdirSync(path.dirname(managedPy5), { recursive: true });
    fs.writeFileSync(managedPy5, 'stub', 'utf8');
    fs.writeFileSync(path.join(managedDir5, 'pyvenv.cfg'), 'home = /uv\n', 'utf8');
    fs.writeFileSync(path.join(managedDir5, VISUAL_EXPLAIN_MANAGED_VENV_MARKER), JSON.stringify({
      managedBy: 'antigravity-context-viewer', purpose: 'visual-explain'
    }), 'utf8');
    const probeManaged5 = async () => ({
      major: 3, minor: 13, version: '3.13.5', executable: managedPy5, prefix: managedDir5,
      inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
      packages: { matplotlib: true, pillow: true, numpy: true, seaborn: false }
    });
    const status5 = await handleVisualExplainConfig({}, {
      ...opts5,
      detectPython: async () => false,
      _probeExecutable: probeManaged5
    });
    assert.equal(status5.ok, true);
    assert.equal(status5.hasPython, true, 'read-only status must detect ready managed venv even when global PATH has no python');

    const write5 = await handleVisualExplainConfig({ enabled: true, mode: 'lite' }, {
      ...opts5,
      detectPython: async () => false,
      _probeExecutable: probeManaged5
    });
    assert.equal(write5.ok, true);
    assert.equal(write5.hasPython, true);
    const md5 = fs.readFileSync(opts5.geminiMdPath, 'utf8');
    assert.ok(md5.includes(managedPy5), 'GEMINI.md must include managed venv path on uv-only host');
    assert.doesNotMatch(md5, /未检测到本机 Python/);

    // 6. discoverTrustedUvBinary rejects symlink in ~/.local/bin/uv pointing to non-uv binary
    const uvHome6 = path.join(tmpRoot, 'uv-home');
    const localBin6 = path.join(uvHome6, '.local', 'bin');
    fs.mkdirSync(localBin6, { recursive: true });
    const decoyBin = path.join(tmpRoot, isWin ? 'not-uv.exe' : 'not-uv');
    if (isWin) {
      fs.writeFileSync(decoyBin, 'decoy', 'utf8');
    } else {
      fs.writeFileSync(decoyBin, '#!/bin/sh\necho "uv 0.9.9"\n', 'utf8');
      fs.chmodSync(decoyBin, 0o755);
    }
    const symUv = path.join(localBin6, isWin ? 'uv.exe' : 'uv');
    try {
      fs.symlinkSync(decoyBin, symUv, 'file');
      const found6 = await discoverTrustedUvBinary({
        platform: process.platform,
        homeDir: uvHome6,
        skipSystemStandardDirs: true,
        env: { PATH: '', LOCALAPPDATA: path.join(tmpRoot, 'empty-local') }
      });
      assert.equal(found6, null, 'symlink pointing to non-uv executable must be rejected');
    } catch (symErr) {
      if (symErr?.code !== 'EPERM' && symErr?.code !== 'EACCES') throw symErr;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('#480 round-2 regressions: probeCandidateFast basename guard, bounded pyvenv.cfg read, writable Conda promotion, env-override priority, and Micromamba + case-insensitive env discovery', async t => {
  const osMod = require('node:os');
  const cp = require('node:child_process');
  const {
    getVisualExplainManagedVenvDir,
    handleVisualExplainConfig,
    handleVisualExplainEnv,
    probeVisualExplainEnvironments
  } = require('../lib/meter-rehydrate');
  const tmpRoot = fs.mkdtempSync(path.join(osMod.tmpdir(), 'ag-ve-r2-'));
  try {
    const isWin = process.platform === 'win32';
    const pyName = isWin ? 'python.exe' : 'python3';
    const binSub = isWin ? 'Scripts' : 'bin';

    // 1. Security boundary: handleVisualExplainConfig (probeCandidateFast) must reject saved non-python
    //    executables (and python-named symlinks targeting non-python binaries) BEFORE spawning a probe.
    const optsSec = fixture('# User Rules\n');
    const prefPath = path.join(optsSec.stateDir, 'visual-explain-env.json');
    fs.mkdirSync(optsSec.stateDir, { recursive: true });
    const rogueExe = path.join(tmpRoot, isWin ? 'not-python.exe' : 'not-python');
    fs.writeFileSync(rogueExe, 'not-a-python-binary', 'utf8');
    fs.writeFileSync(prefPath, JSON.stringify({ selectedPythonPath: rogueExe, selectedTierLabel: 'Local Python' }), 'utf8');

    let probeSpawnCount = 0;
    const origExecFile = cp.execFile;
    t.mock.method(cp, 'execFile', (file, ...args) => {
      if (String(file || '').toLowerCase().includes('not-python') || String(file || '').toLowerCase().includes('fake-venv')) {
        probeSpawnCount++;
      }
      return origExecFile.call(cp, file, ...args);
    });

    const secRes1 = await handleVisualExplainConfig({}, {
      ...optsSec,
      detectPython: async () => false
    });
    assert.equal(secRes1.ok, true);
    assert.equal(secRes1.hasPython, false, 'saved non-python executable must be rejected by probeCandidateFast');
    assert.equal(probeSpawnCount, 0, 'probeCandidateFast must never spawn a non-python binary');

    // 1b. Python-named symlink inside a fake venv dir whose realPath is non-python must also be rejected before spawn
    const fakeVenvDir = path.join(tmpRoot, 'fake-venv');
    const fakeVenvBin = path.join(fakeVenvDir, binSub);
    fs.mkdirSync(fakeVenvBin, { recursive: true });
    fs.writeFileSync(path.join(fakeVenvDir, 'pyvenv.cfg'), 'home = /tmp\n', 'utf8');
    const symPy = path.join(fakeVenvBin, pyName);
    try {
      fs.symlinkSync(rogueExe, symPy, 'file');
      fs.writeFileSync(prefPath, JSON.stringify({ selectedPythonPath: symPy, selectedTierLabel: 'Virtual Env' }), 'utf8');
      const secRes2 = await handleVisualExplainConfig({}, {
        ...optsSec,
        detectPython: async () => false
      });
      assert.equal(secRes2.ok, true);
      assert.equal(secRes2.hasPython, false, 'python symlink pointing to non-python realPath must be rejected');
      assert.equal(probeSpawnCount, 0, 'probeCandidateFast must never spawn a symlink targeting non-python');
    } catch (symErr) {
      if (symErr?.code !== 'EPERM' && symErr?.code !== 'EACCES') throw symErr;
    }

    // 1c. Deterministic safe.realPath basename guard test (runs even on unprivileged Windows hosts without symlink rights)
    const revealMod = require('../lib/meter-file-reveal');
    const mockSymPy = path.join(fakeVenvBin, pyName);
    if (!fs.existsSync(mockSymPy)) fs.writeFileSync(mockSymPy, 'stub', 'utf8');
    fs.writeFileSync(prefPath, JSON.stringify({ selectedPythonPath: mockSymPy, selectedTierLabel: 'Virtual Env' }), 'utf8');
    const resolveMock = t.mock.method(revealMod, 'resolveLocalPathSafe', (raw) => ({
      ok: true,
      inputPath: raw,
      realPath: rogueExe,
      resolvedPath: rogueExe
    }));
    try {
      const secRes3 = await handleVisualExplainConfig({}, {
        ...optsSec,
        detectPython: async () => false
      });
      assert.equal(secRes3.ok, true);
      assert.equal(secRes3.hasPython, false, 'probeCandidateFast must reject when safe.realPath basename is non-python');
      assert.equal(probeSpawnCount, 0, 'deterministic realPath basename rejection must never spawn');
    } finally {
      resolveMock.mock.restore();
    }

    // 1d. Symlink targeting uv/tools/.../python must also be rejected before spawn
    const uvToolsRealPy = path.join(tmpRoot, 'uv', 'tools', 'ruff', binSub, pyName);
    const uvToolsMock = t.mock.method(revealMod, 'resolveLocalPathSafe', (raw) => ({
      ok: true,
      inputPath: raw,
      realPath: uvToolsRealPy,
      resolvedPath: uvToolsRealPy
    }));
    try {
      const secRes4 = await handleVisualExplainConfig({}, {
        ...optsSec,
        detectPython: async () => false
      });
      assert.equal(secRes4.ok, true);
      assert.equal(secRes4.hasPython, false, 'probeCandidateFast must reject symlink resolving into uv/tools');
      assert.equal(probeSpawnCount, 0, 'uv/tools realPath rejection must never spawn');
    } finally {
      uvToolsMock.mock.restore();
    }

    // 2. Bounded pyvenv.cfg read in VISUAL_EXPLAIN_ENV_PROBE_PY (8192 bytes max)
    const rehydrateSrc = fs.readFileSync(path.join(__dirname, '../lib/meter-rehydrate.js'), 'utf8');
    assert.ok(rehydrateSrc.includes('f.read(8192).splitlines()'), 'VISUAL_EXPLAIN_ENV_PROBE_PY must bound pyvenv.cfg reads to 8192 bytes');
    assert.equal(rehydrateSrc.includes('startswith(("uv =", "uv=")) for line in f)'), false, 'must not iterate unbounded pyvenv.cfg file');

    // 2b. Live Python verification of bounded pyvenv.cfg read when a host Python 3 binary is available
    const probeMatch = rehydrateSrc.match(/const VISUAL_EXPLAIN_ENV_PROBE_PY = (\[[\s\S]*?\])\.join\('\\n'\);/);
    assert.ok(probeMatch, 'VISUAL_EXPLAIN_ENV_PROBE_PY definition must be extractable');
    const liveProbePy = new Function(`return (${probeMatch[1]}).join('\\n')`)();
    const hostPyCmd = isWin ? 'python' : 'python3';
    const hostPyCheck = cp.spawnSync(hostPyCmd, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8', timeout: 2000, windowsHide: true });
    if (hostPyCheck.status === 0 && String(hostPyCheck.stdout || '').trim() === '3') {
      const cfgWithin = path.join(tmpRoot, 'cfg-within-8k');
      const cfgBeyond = path.join(tmpRoot, 'cfg-beyond-8k');
      fs.mkdirSync(cfgWithin, { recursive: true });
      fs.mkdirSync(cfgBeyond, { recursive: true });
      fs.writeFileSync(path.join(cfgWithin, 'pyvenv.cfg'), 'home = /py\n' + 'x = ' + 'a'.repeat(1024) + '\nuv = 0.5.0\n', 'utf8');
      fs.writeFileSync(path.join(cfgBeyond, 'pyvenv.cfg'), 'home = /py\n# ' + 'b'.repeat(9000) + '\nuv = 0.5.0\n', 'utf8');
      const runProbeWithPrefix = (prefixDir) => {
        const res = cp.spawnSync(hostPyCmd, ['-B', '-c', `import sys; sys.prefix = ${JSON.stringify(prefixDir)}\n` + liveProbePy], {
          encoding: 'utf8', timeout: 3000, windowsHide: true
        });
        assert.equal(res.status, 0, `host python probe failed: ${res.stderr}`);
        return JSON.parse(String(res.stdout || '').trim().split(/\r?\n/).pop());
      };
      assert.equal(runProbeWithPrefix(cfgWithin).isUvVenv, true, 'uv = line within 8192 bytes must be detected');
      assert.equal(runProbeWithPrefix(cfgBeyond).isUvVenv, false, 'uv = line beyond 8192 bytes must be ignored by bounded read');
    }

    // 3. Writable Conda discovered via PATH or AG_METER_PYTHON (cand.tier === 2, inVenv === false)
    //    must be promoted to Tier 1 Conda with installStrategy='direct' (not base_python),
    //    while uv-python/pyenv base runtimes stay Tier 2 and ProgramData Conda stays read_only_env.
    const condaPromoOpts = fixture();
    const promoReport = await probeVisualExplainEnvironments({
      ...condaPromoOpts,
      platform: 'win32',
      _discoverCandidates: async () => [
        { executable: 'D:\\Miniconda3\\envs\\viz\\python.exe', tier: 2, tierLabel: 'Local Python', source: 'path', name: 'Local Python' },
        { executable: 'D:\\Micromamba\\envs\\plot\\python.exe', tier: 2, tierLabel: 'Local Python', source: 'env-override', name: 'Local Python' },
        { executable: 'C:\\ProgramData\\Anaconda3\\python.exe', tier: 2, tierLabel: 'Local Python', source: 'path', name: 'Local Python' },
        { executable: 'C:\\uv\\python\\cpython-3.13\\python.exe', tier: 2, tierLabel: 'uv Python', source: 'uv-python', name: 'uv:cpython-3.13' },
        { executable: 'C:\\pyenv\\versions\\3.12.4\\python.exe', tier: 2, tierLabel: 'pyenv', source: 'pyenv', name: 'pyenv:3.12.4' },
        { executable: 'C:\\pyenv\\versions\\3.12.4-venv\\Scripts\\python.exe', tier: 2, tierLabel: 'pyenv', source: 'pyenv', name: 'pyenv:3.12.4-venv' }
      ],
      _probeExecutable: async exe => {
        const isPyenvVenv = exe.includes('3.12.4-venv');
        const isBaseUvOrPyenv = (exe.includes('\\uv\\') || exe.includes('\\pyenv\\')) && !isPyenvVenv;
        return {
          major: 3, minor: 12, version: '3.12.8', executable: exe,
          prefix: path.win32.dirname(exe),
          sitePackages: path.win32.join(path.win32.dirname(exe), 'Lib', 'site-packages'),
          inVenv: isPyenvVenv,
          isConda: !isBaseUvOrPyenv && !isPyenvVenv,
          externallyManaged: exe.includes('\\uv\\'),
          hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        };
      }
    });
    const byExe = new Map(promoReport.environments.map(e => [e.executable, e]));
    assert.equal(byExe.get('D:\\Miniconda3\\envs\\viz\\python.exe').tier, 1);
    assert.equal(byExe.get('D:\\Miniconda3\\envs\\viz\\python.exe').tierLabel, 'Conda');
    assert.equal(byExe.get('D:\\Miniconda3\\envs\\viz\\python.exe').installStrategy, 'direct');
    assert.equal(byExe.get('D:\\Miniconda3\\envs\\viz\\python.exe').protectedReason, '');

    assert.equal(byExe.get('D:\\Micromamba\\envs\\plot\\python.exe').tier, 1);
    assert.equal(byExe.get('D:\\Micromamba\\envs\\plot\\python.exe').tierLabel, 'Conda');
    assert.equal(byExe.get('D:\\Micromamba\\envs\\plot\\python.exe').installStrategy, 'direct');

    assert.equal(byExe.get('C:\\ProgramData\\Anaconda3\\python.exe').tier, 1);
    assert.equal(byExe.get('C:\\ProgramData\\Anaconda3\\python.exe').installStrategy, 'managed_venv');
    assert.equal(byExe.get('C:\\ProgramData\\Anaconda3\\python.exe').protectedReason, 'read_only_env');

    assert.equal(byExe.get('C:\\uv\\python\\cpython-3.13\\python.exe').tier, 2);
    assert.equal(byExe.get('C:\\uv\\python\\cpython-3.13\\python.exe').installStrategy, 'managed_venv');
    assert.equal(byExe.get('C:\\pyenv\\versions\\3.12.4\\python.exe').tier, 2);
    assert.equal(byExe.get('C:\\pyenv\\versions\\3.12.4\\python.exe').installStrategy, 'managed_venv');
    assert.equal(byExe.get('C:\\pyenv\\versions\\3.12.4-venv\\Scripts\\python.exe').tier, 1, 'true inVenv under pyenv source must still promote to Tier 1');
    assert.equal(byExe.get('C:\\pyenv\\versions\\3.12.4-venv\\Scripts\\python.exe').tierLabel, 'Virtual Env');
    assert.equal(byExe.get('C:\\pyenv\\versions\\3.12.4-venv\\Scripts\\python.exe').installStrategy, 'direct');

    // 4. byTier[2] prioritizes source === 'env-override' (AG_METER_PYTHON) ahead of 15+ uv/pyenv runtimes
    //    before .slice(0, 12) so install never falsely rejects AG_METER_PYTHON as untrusted_python.
    const overrideExe = isWin ? 'D:\\CustomPy\\python.exe' : '/opt/custom-py/bin/python3';
    const manyUv = Array.from({ length: 15 }, (_, idx) => ({
      executable: isWin ? `C:\\uv\\python\\cpython-3.12.${idx}\\python.exe` : `/home/u/.local/share/uv/python/cpython-3.12.${idx}/bin/python3`,
      tier: 2,
      tierLabel: 'uv Python',
      source: 'uv-python',
      name: `uv:cpython-3.12.${idx}`
    }));
    const optsOverride = fixture();
    const overrideProbe = await probeVisualExplainEnvironments({
      ...optsOverride,
      platform: process.platform,
      _discoverCandidates: async () => [
        ...manyUv,
        { executable: overrideExe, tier: 2, tierLabel: 'Local Python', source: 'env-override', name: 'Local Python' }
      ],
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.8', executable: exe,
        inVenv: false, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
      })
    });
    assert.equal(overrideProbe.environments.length, 12, 'Tier 2 budget remains capped at 12');
    assert.ok(
      overrideProbe.environments.some(e => e.executable === overrideExe),
      'AG_METER_PYTHON env-override must not be dropped by Tier 2 slice(0, 12)'
    );

    // Also verify deduped env-override pointing at the 15th uv-python is still preserved ahead of slice(0, 12)
    const fifteenthUv = manyUv[14].executable;
    const dedupOverrideProbe = await probeVisualExplainEnvironments({
      ...optsOverride,
      platform: process.platform,
      _discoverCandidates: async () => [
        ...manyUv,
        { executable: fifteenthUv, tier: 2, tierLabel: 'Local Python', source: 'env-override', name: 'Local Python' }
      ],
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.8', executable: exe,
        inVenv: false, isConda: false, externallyManaged: true, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
      })
    });
    assert.ok(
      dedupOverrideProbe.environments.some(e => e.executable === fifteenthUv),
      'AG_METER_PYTHON matching a late uv-python candidate must stay prioritized before slice(0, 12)'
    );

    // Ensure handleVisualExplainEnv install accepts the env-override target instead of returning untrusted_python
    const managedDir4 = getVisualExplainManagedVenvDir(optsOverride);
    const managedPy4 = path.join(managedDir4, binSub, pyName);
    const installed4 = new Set();
    const overrideInstall = await handleVisualExplainEnv({
      action: 'install',
      pythonPath: overrideExe,
      packages: ['matplotlib']
    }, {
      ...optsOverride,
      platform: process.platform,
      _discoverCandidates: async () => [
        ...manyUv,
        { executable: overrideExe, tier: 2, tierLabel: 'Local Python', source: 'env-override', name: 'Local Python' }
      ],
      _discoverUvBinary: async () => null,
      _execInstall: async (exe, args) => {
        if (args[1] === 'venv') {
          fs.mkdirSync(path.dirname(managedPy4), { recursive: true });
          fs.writeFileSync(managedPy4, 'stub', 'utf8');
          fs.writeFileSync(path.join(managedDir4, 'pyvenv.cfg'), 'home = /custom\n', 'utf8');
          return { ok: true, exitCode: 0, logTail: '' };
        }
        if (args[1] === 'pip') {
          installed4.add('matplotlib');
          return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib' };
        }
        return { ok: false, exitCode: 1, logTail: 'unexpected' };
      },
      _probeExecutable: async exe => {
        if (exe.toLowerCase() === managedPy4.toLowerCase()) {
          return {
            major: 3, minor: 12, version: '3.12.8', executable: managedPy4, prefix: managedDir4,
            inVenv: true, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
            packages: { matplotlib: installed4.has('matplotlib'), pillow: true, numpy: true, seaborn: false }
          };
        }
        return {
          major: 3, minor: 12, version: '3.12.8', executable: exe,
          inVenv: false, isConda: false, externallyManaged: false, hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        };
      }
    });
    assert.equal(overrideInstall.ok, true, `expected env-override install to be trusted: ${JSON.stringify(overrideInstall)}`);

    // 5. Micromamba env discovery (MAMBA_ROOT_PREFIX, ~/micromamba, %LOCALAPPDATA%\micromamba)
    //    and case-insensitive env reading in discoverVisualExplainCandidates.
    const mambaHome = path.join(tmpRoot, 'mamba-home');
    const mambaState = path.join(tmpRoot, 'mamba-state');
    const mambaPrefixRoot = path.join(tmpRoot, 'custom-mamba-root');
    const mambaLocalApp = path.join(tmpRoot, 'mamba-localappdata');
    const makeMambaEnvPy = (rootDir, envName) => {
      const py = isWin
        ? path.join(rootDir, 'envs', envName, 'python.exe')
        : path.join(rootDir, 'envs', envName, 'bin', 'python');
      fs.mkdirSync(path.dirname(py), { recursive: true });
      fs.mkdirSync(path.join(rootDir, 'envs', envName, 'conda-meta'), { recursive: true });
      fs.writeFileSync(py, 'mamba-stub', 'utf8');
      return py;
    };
    const pyPrefix = makeMambaEnvPy(mambaPrefixRoot, 'viz-prefix');
    const pyHome = makeMambaEnvPy(path.join(mambaHome, 'micromamba'), 'viz-home');
    const pyLocal = isWin ? makeMambaEnvPy(path.join(mambaLocalApp, 'micromamba'), 'viz-local') : '';
    const pyLowerOverride = path.join(tmpRoot, 'lower-override', pyName);
    fs.mkdirSync(path.dirname(pyLowerOverride), { recursive: true });
    fs.writeFileSync(pyLowerOverride, 'override-stub', 'utf8');

    const mambaReport = await probeVisualExplainEnvironments({
      homeDir: mambaHome,
      stateDir: mambaState,
      platform: process.platform,
      env: {
        path: '',
        mamba_root_prefix: mambaPrefixRoot,
        localappdata: mambaLocalApp,
        ag_meter_python: pyLowerOverride
      },
      _probeExecutable: async exe => {
        const norm = exe.toLowerCase();
        if (!norm.startsWith(tmpRoot.toLowerCase())) return null;
        const isConda = norm.includes('mamba');
        return {
          major: 3, minor: 12, version: '3.12.7', executable: exe,
          prefix: isWin ? path.dirname(exe) : path.dirname(path.dirname(exe)),
          inVenv: false, isConda, externallyManaged: false,
          hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        };
      }
    });
    const foundExes = new Set(mambaReport.environments.map(e => e.executable.toLowerCase()));
    assert.equal(foundExes.has(pyPrefix.toLowerCase()), true, 'must discover MAMBA_ROOT_PREFIX/envs/* via case-insensitive env lookup');
    assert.equal(foundExes.has(pyHome.toLowerCase()), true, 'must discover ~/micromamba/envs/*');
    if (isWin) {
      assert.equal(foundExes.has(pyLocal.toLowerCase()), true, 'must discover %LOCALAPPDATA%\\micromamba\\envs/* via case-insensitive env lookup');
    }
    assert.equal(foundExes.has(pyLowerOverride.toLowerCase()), true, 'must discover ag_meter_python via case-insensitive env lookup');
    const prefixEnv = mambaReport.environments.find(e => e.executable.toLowerCase() === pyPrefix.toLowerCase());
    assert.equal(prefixEnv.tier, 1);
    assert.equal(prefixEnv.tierLabel, 'Conda');
    assert.equal(prefixEnv.installStrategy, 'direct');

    // 5b. ~/.conda/environments.txt with POSIX bin/python3-only Conda/Micromamba prefix
    const posixHome = path.join(tmpRoot, 'posix-conda-home');
    const posixEnvPrefix = path.join(tmpRoot, 'posix-mamba-env');
    const posixPy3 = path.join(posixEnvPrefix, 'bin', 'python3');
    fs.mkdirSync(path.join(posixHome, '.conda'), { recursive: true });
    fs.mkdirSync(path.join(posixEnvPrefix, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(posixEnvPrefix, 'conda-meta'), { recursive: true });
    fs.writeFileSync(posixPy3, 'py3-stub', 'utf8');
    fs.writeFileSync(path.join(posixHome, '.conda', 'environments.txt'), posixEnvPrefix + '\n', 'utf8');
    const posixTxtReport = await probeVisualExplainEnvironments({
      homeDir: posixHome,
      stateDir: path.join(tmpRoot, 'posix-state'),
      platform: 'linux',
      env: { path: '' },
      _probeExecutable: async exe => {
        if (!exe.toLowerCase().includes('posix-mamba-env')) return null;
        return {
          major: 3, minor: 12, version: '3.12.7', executable: exe,
          prefix: posixEnvPrefix, inVenv: false, isConda: true, externallyManaged: false,
          hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
          packages: { matplotlib: false, pillow: false, numpy: false, seaborn: false }
        };
      }
    });
    assert.equal(
      posixTxtReport.environments.some(e => e.executable === posixPy3),
      true,
      '~/.conda/environments.txt must resolve POSIX bin/python3-only environments'
    );

    // 6. Sibling symlink alias matching (e.g. uv minor-version dir symlink `cpython-3.11` vs concrete
    //    `cpython-3.11.15`): select/install must match via canonical dedupPath instead of failing
    //    untrusted_python, while an untrusted rogue venv pointing to the same base must stay rejected.
    const uvPoolDir = path.join(tmpRoot, 'uv-pool');
    const concreteDir = path.join(uvPoolDir, 'cpython-3.11.15');
    const aliasDir = path.join(uvPoolDir, 'cpython-3.11');
    const concreteBinDir = isWin ? concreteDir : path.join(concreteDir, 'bin');
    const concretePy = path.join(concreteBinDir, pyName);
    fs.mkdirSync(concreteBinDir, { recursive: true });
    fs.writeFileSync(concretePy, 'py-stub', 'utf8');
    try {
      fs.symlinkSync(concreteDir, aliasDir, isWin ? 'junction' : 'dir');
      const aliasPy = path.join(isWin ? aliasDir : path.join(aliasDir, 'bin'), pyName);
      const aliasOpts = fixture();
      const aliasManagedDir = getVisualExplainManagedVenvDir(aliasOpts);
      const aliasManagedPy = path.join(aliasManagedDir, binSub, pyName);
      const normConcrete = isWin ? concretePy.toLowerCase() : fs.realpathSync(concretePy);

      const otherBasePy = path.join(tmpRoot, 'other-base', pyName);
      fs.mkdirSync(path.dirname(otherBasePy), { recursive: true });
      fs.writeFileSync(otherBasePy, 'py-other', 'utf8');
      const aliasDisc = async () => [
        {
          executable: otherBasePy,
          tier: 2,
          tierLabel: 'Local Python',
          source: 'path',
          name: 'Python 3.12'
        },
        {
          executable: aliasPy,
          tier: 2,
          tierLabel: 'uv Python',
          source: 'uv-python',
          name: 'uv:cpython-3.11',
          normKey: normConcrete
        }
      ];
      const aliasProbe = async exe => ({
        major: 3, minor: exe === otherBasePy ? 12 : 11, version: exe === otherBasePy ? '3.12.9' : '3.11.15', executable: exe,
        prefix: exe === aliasManagedPy ? aliasManagedDir : (exe === otherBasePy ? path.dirname(otherBasePy) : concreteDir),
        inVenv: exe === aliasManagedPy,
        isConda: false,
        externallyManaged: exe !== aliasManagedPy,
        hasPip: true, hasVenv: true, hasEnsurepip: true, isEmbeddable: false,
        packages: { matplotlib: exe === aliasManagedPy, pillow: true, numpy: true, seaborn: false }
      });

      // Probe with concrete path while discovered candidate uses sibling symlink -> must still select it
      const probeWithConcrete = await probeVisualExplainEnvironments({
        ...aliasOpts,
        platform: process.platform,
        selectedPythonPath: concretePy,
        _discoverCandidates: aliasDisc,
        _probeExecutable: aliasProbe
      });
      assert.equal(probeWithConcrete.selected?.executable, aliasPy, 'concrete sibling path must match symlinked candidate');

      // select via concrete sibling path -> must succeed and save canonical candidate
      const selectAliasRes = await handleVisualExplainEnv(
        { action: 'select', pythonPath: concretePy },
        { ...aliasOpts, platform: process.platform, _discoverCandidates: aliasDisc, _probeExecutable: aliasProbe }
      );
      assert.equal(selectAliasRes.ok, true, `select via concrete sibling alias must succeed: ${JSON.stringify(selectAliasRes)}`);
      assert.equal(selectAliasRes.selected?.executable, aliasPy);

      // install via concrete sibling path -> must trust and route cleanly instead of untrusted_python
      const installAliasRes = await handleVisualExplainEnv(
        { action: 'install', pythonPath: concretePy, packages: ['matplotlib'] },
        {
          ...aliasOpts,
          platform: process.platform,
          _discoverCandidates: aliasDisc,
          _discoverUvBinary: async () => null,
          _probeExecutable: aliasProbe,
          _execInstall: async (exe, args) => {
            if (args[1] === 'venv') {
              fs.mkdirSync(path.dirname(aliasManagedPy), { recursive: true });
              fs.writeFileSync(aliasManagedPy, 'stub', 'utf8');
              fs.writeFileSync(path.join(aliasManagedDir, 'pyvenv.cfg'), `home = ${concreteDir}\n`, 'utf8');
              return { ok: true, exitCode: 0, logTail: '' };
            }
            return { ok: true, exitCode: 0, logTail: 'Successfully installed matplotlib' };
          }
        }
      );
      assert.equal(installAliasRes.ok, true, `install via concrete sibling alias must succeed: ${JSON.stringify(installAliasRes)}`);

      // Security negative: an untrusted rogue venv with its own pyvenv.cfg symlinking its python to
      // the trusted base Python must NEVER match the trusted base Python (PEP 405 isolation).
      const rogueVenvDir = path.join(tmpRoot, 'rogue-venv');
      const rogueBinDir = path.join(rogueVenvDir, binSub);
      const rogueVenvPy = path.join(rogueBinDir, pyName);
      fs.mkdirSync(rogueBinDir, { recursive: true });
      fs.writeFileSync(path.join(rogueVenvDir, 'pyvenv.cfg'), `home = ${concreteDir}\n`, 'utf8');
      try {
        fs.symlinkSync(concretePy, rogueVenvPy, 'file');
        const rogueRes = await handleVisualExplainEnv(
          { action: 'install', pythonPath: rogueVenvPy, packages: ['matplotlib'] },
          {
            ...aliasOpts,
            platform: process.platform,
            _discoverCandidates: aliasDisc,
            _probeExecutable: aliasProbe,
            _execInstall: async () => { throw new Error('rogue venv must never spawn installer'); }
          }
        );
        assert.equal(rogueRes.ok, false);
        assert.equal(rogueRes.reason, 'untrusted_python', 'untrusted venv symlinking to trusted base must remain rejected');
      } catch (fileSymErr) {
        if (fileSymErr?.code !== 'EPERM' && fileSymErr?.code !== 'EACCES') throw fileSymErr;
      }
    } catch (dirSymErr) {
      if (dirSymErr?.code !== 'EPERM' && dirSymErr?.code !== 'EACCES') throw dirSymErr;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
