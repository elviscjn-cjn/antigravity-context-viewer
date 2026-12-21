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
  await click('choice');
  await waitFor('choice.getAttribute("aria-checked")==="true" && !choice.disabled');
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

test('Wave 4 (#8): Tier-1 virtual-env probe discovers VIRTUAL_ENV, uv, Poetry and pyenv alongside Conda', async () => {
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
    const uvPy = mkPy(isWin ? 'uv-py/cpython-3.12/python.exe' : 'uv-py/cpython-3.12/bin/python3');
    const poetryPy = mkPy(isWin ? 'poetry-envs/demo-proj/Scripts/python.exe' : 'poetry-envs/demo-proj/bin/python3');
    const pyenvPy = mkPy(isWin ? 'pyenv-root/versions/3.12.7/python.exe' : 'pyenv-root/versions/3.12.7/bin/python3');

    const report = await probeVisualExplainEnvironments({
      platform: process.platform,
      homeDir: tmpRoot,
      stateDir: path.join(tmpRoot, 'state'),
      env: {
        PATH: '',
        VIRTUAL_ENV: path.join(tmpRoot, 'active-venv'),
        UV_PYTHON_INSTALL_DIR: path.join(tmpRoot, 'uv-py'),
        POETRY_VIRTUALENVS_PATH: path.join(tmpRoot, 'poetry-envs'),
        PYENV_ROOT: path.join(tmpRoot, 'pyenv-root')
      },
      _probeExecutable: async exe => ({
        major: 3, minor: 12, version: '3.12.7', executable: exe,
        packages: {
          matplotlib: exe === venvPy || exe === uvPy,
          pillow: exe === venvPy || exe === uvPy,
          numpy: exe === venvPy || exe === uvPy,
          seaborn: exe === venvPy
        }
      })
    });

    assert.equal(report.ok, true);
    const tier1 = report.environments.filter(e => e.tier === 1);
    const labels = new Set(tier1.map(e => e.tierLabel));
    assert.ok(labels.has('Virtual Env'), 'must discover active VIRTUAL_ENV');
    assert.ok(labels.has('uv'), 'must discover uv Python');
    assert.ok(labels.has('Poetry'), 'must discover Poetry virtualenv');
    assert.ok(labels.has('pyenv'), 'must discover pyenv version');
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
