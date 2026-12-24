'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const api = require('../lib/meter-quota-autostart');

const main = 'shared_gemini_main';
const third = 'shared_3p_pool';
const carbon = 'shared_gemini_carbon';
const account = 'acct_0123456789abcdef';
const other = 'acct_0123456789abcdea';
const now = Date.UTC(2026, 11, 19, 8);
const source = 'host_quota_summary';
const config = { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [main] };
const full = { remainingFraction: 1, hasResetTime: false, resetAtMs: null, source };
const active = { ...full, remainingFraction: .85, hasResetTime: true, resetAtMs: now + 604800000 };
function snapshot(weekly = full, five = full, edits = {}) {
  return {
    source, isFresh: true, accountScopeKey: account, fetchedAtMs: now,
    pools: { [main]: { source, buckets: { weekly, '5h': five } } }, ...edits
  };
}

test('auto-start is opt-in, 5H depends on 7D, pool selection and retry settings are bounded', () => {
  const norm = api.normalizeQuotaAutoStartConfig;
  assert.deepEqual(norm(null), {
    weeklyEnabled: false, fiveHourEnabled: false, enabledPools: [],
    channel: 'conversation_ls', cooldownMinutes: 30, maxAttemptsPerCycle: 2
  });
  assert.equal(norm({ fiveHourEnabled: true }).fiveHourEnabled, false);
  assert.equal(norm({ weeklyEnabled: 'true', fiveHourEnabled: true }).weeklyEnabled, false);
  assert.equal(norm({ ...config, weeklyEnabled: false }).fiveHourEnabled, false);
  const changed = norm({
    ...config, enabledPools: [main, main, 'unknown', '__proto__', null, third, carbon],
    channel: 'arbitrary', cooldownMinutes: 0, maxAttemptsPerCycle: 99
  });
  assert.equal(changed.fiveHourEnabled, true);
  assert.deepEqual(changed.enabledPools, [main, third, carbon]);
  assert.equal(changed.channel, 'conversation_ls');
  assert.equal(changed.cooldownMinutes, 15);
  assert.equal(changed.maxAttemptsPerCycle, 3);
  assert.equal(norm({ cooldownMinutes: 999 }).cooldownMinutes, 180);
  assert.equal(norm({ maxAttemptsPerCycle: -5 }).maxAttemptsPerCycle, 1);
});

test('decision tree requires explicit, fresh full fractions, gives 7D precedence and gates 5H on an active week', () => {
  const detect = (snap, cfg = config) => api.detectUnstartedQuotaTargets(snap, cfg, now);
  const weekly = [{ poolKey: main, windowKey: 'weekly', reason: 'weekly_unstarted' }];
  assert.deepEqual(detect(snapshot()), weekly);
  assert.deepEqual(detect(snapshot({ ...full, remainingFraction: .9999 })), weekly);
  assert.deepEqual(detect(snapshot({ ...full, resetAtMs: now, hasResetTime: true })), weekly);
  assert.deepEqual(detect(snapshot({ ...full, resetAtMs: now - 1, hasResetTime: true })), weekly);
  assert.deepEqual(detect(snapshot(active)), [{ poolKey: main, windowKey: '5h', reason: 'five_hour_unstarted' }]);
  assert.deepEqual(detect(snapshot(active), { ...config, fiveHourEnabled: false }), []);
  assert.deepEqual(detect(snapshot(), { ...config, weeklyEnabled: false }), []);
  assert.deepEqual(detect(snapshot(), { ...config, enabledPools: [third] }), []);
  assert.deepEqual(detect(snapshot(active, active)), []);
  assert.deepEqual(detect(snapshot(null)), []);
  for (const remainingFraction of [.85, .9998, 0, 1.2, NaN, Infinity, '1', null]) {
    assert.deepEqual(detect(snapshot({ ...full, remainingFraction })), []);
  }
  for (const flag of [{ source: 'host_user_status' }, { isFresh: false }, { isFresh: undefined },
    { suspended: true }, { status: 'validation_required' }, { authInvalid: true }, { identityVerified: false }]) {
    assert.deepEqual(detect(snapshot(full, full, flag)), []);
  }
  for (const flag of [{ source: 'client_config' }, { noPermission: true }, { disabled: true }]) {
    const snap = snapshot();
    Object.assign(snap.pools[main], flag);
    assert.deepEqual(detect(snap), []);
    assert.deepEqual(detect(snapshot({ ...full, ...flag })), []);
  }
  const multi = snapshot();
  multi.pools[carbon] = { buckets: { weekly: active, '5h': full } };
  multi.pools[third] = { buckets: { weekly: full } };
  assert.deepEqual(detect(multi, { ...config, enabledPools: [main, carbon] }),
    [...weekly, { poolKey: carbon, windowKey: '5h', reason: 'five_hour_unstarted' }]);
});

const flash = { modelId: 'gemini-4-flash', label: 'Gemini Flash' };
const lite = { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' };
const haiku = { modelId: 'claude-haiku-4' };
test('model selection uses available variants, pool membership and minimum supported effort without mutating configs', () => {
  const pick = (models, pool = main) => api.selectMinimalModelForPool(models, pool);
  const hd = { modelId: 'gemini-4-hydrogen-low' };
  const neon = { modelId: 'gemini-4-neon-minimal' };
  const list = Object.freeze([flash, neon, hd, { ...lite, supportedThinkingLevels: ['HIGH', 'LOW', 'MINIMAL'] }]);
  assert.equal(pick(list).modelId, lite.modelId);
  assert.deepEqual(pick(list).thinkingHint, { thinkingLevel: 'MINIMAL' });
  assert.deepEqual(pick([{ ...flash, supportsThinking: false }]).thinkingHint, { thinkingBudget: 0 });
  assert.deepEqual(pick([{ ...lite, supportedThinkingLevels: ['HIGH', 'LOW'] }]).thinkingHint, { thinkingLevel: 'LOW' });
  assert.equal(pick([neon, hd]).modelId, hd.modelId);
  assert.equal(pick([hd, { modelId: 'gemini-4-flash-high' }, flash]).modelId, flash.modelId);
  const gpt = { model_id: 'gpt-oss-120b-low' };
  const sonnet = { modelOrAlias: { model: 'claude-sonnet-5' }, label: 'Sonnet' };
  assert.equal(pick([haiku, sonnet, gpt], third).modelId, gpt.model_id);
  assert.equal(pick([haiku, sonnet], third).modelId, haiku.modelId);
  assert.equal(pick([sonnet, { modelId: 'claude-sonnet-thinking' }], third).modelId, sonnet.modelOrAlias.model);
  const carbons = [{ modelId: 'gemini-4-carbon-high' }, { modelId: 'gemini-4-carbon-low' }, lite];
  assert.equal(pick(carbons, carbon).modelId, carbons[1].modelId);
  assert.equal(pick([haiku, { modelId: 'gemini-4-argon' }]), null);
  assert.equal(pick([{ ...flash, poolKey: third }]), null);
  assert.equal(pick([{ modelId: 'future-low', sharedGroupKey: main }]).modelId, 'future-low');
});

test('model selector excludes unavailable, internal, historical, external, unentitled and non-conversation configs', () => {
  for (const flag of [{ disabled: true }, { enabled: false }, { noPermission: true }, { isInternal: true },
    { isHistorical: true }, { is_historical: true }, { is_internal: true }, { no_permission: true },
    { tagTitle: 'Unavailable' }, { quotaInfo: { disabled: true } }, { isCustom: true },
    { modelId: 'tab_test' }, { model_id: 'chat_12' }, { modelOrAlias: { model: 'chat_hidden' } },
    { modelId: 'name@example.invalid' }, { modelId: 'gemini-2.5-flash' }]) {
    const result = api.selectMinimalModelForPool([{ ...lite, ...flag }], main);
    assert.equal(result, null, JSON.stringify(flag));
  }
  assert.equal(api.selectMinimalModelForPool(null, main), null);
});

const tag = 'acv-quota-autostart';
const title = '[Auto-Start Quota Probe]';
const asConversation = (id, runState = 'RUN_STATE_IDLE', edits = {}) => ({
  id, annotations: { title, tags: [tag] }, state: { runState }, ...edits
});

test('conversation channel sends only 只回复ok to a new tagged conversation, waits for IDLE, and deletes its own id', async () => {
  const ops = [];
  let clock = 0, polls = 0;
  const call = async (method, body) => {
    ops.push(method);
    if (method === 'CreateConversation') {
      assert.deepEqual(body, { title, model: lite.modelId, tags: [tag], prompt: [{ text: '只回复ok' }] });
      assert.deepEqual(Object.keys(body).sort(), ['model', 'prompt', 'tags', 'title']);
      return { conversation: asConversation('probe-1', 2) };
    }
    assert.deepEqual(body, { conversationId: 'probe-1' });
    if (method === 'GetConversation') return asConversation('probe-1', ++polls < 2 ? 'RUN_STATE_RUNNING' : 1);
    return {};
  };
  const channel = api.createConversationChannel({ call, nowFn: () => clock, delay: async ms => { clock += ms; } });
  const result = await channel.invokeTrigger({ modelId: lite.modelId,
    onCreated: id => ops.push('own ' + id), onDeleted: id => ops.push('removed ' + id) });
  assert.equal(result.ok, true);
  assert.equal(clock, 2000);
  assert.deepEqual(ops, ['CreateConversation', 'own probe-1', 'GetConversation', 'GetConversation',
    'GetConversation', 'DeleteConversation', 'removed probe-1']);
});

test('conversation scan follows pages, handles runState variants and fails closed on missing or cyclic pages', async () => {
  const list = body => body.pageToken ? { conversations: [asConversation('active', 2)] }
    : { conversations: [asConversation('idle')], nextPageToken: 'next' };
  const channel = api.createConversationChannel({ call: async (method, body) => {
    assert.equal(method, 'ListConversations');
    return list(body);
  } });
  assert.equal((await channel.listRunningConversations()).length, 1);
  for (const bad of [null, { error: 'denied' }, { conversations: [], nextPageToken: 'same' }]) {
    const invalid = api.createConversationChannel({ call: async () => bad });
    await assert.rejects(invalid.listRunningConversations());
  }
});

test('temporary conversation cleanup is bounded on timeout and failed polls, never deletes a different conversation', async () => {
  for (const mode of ['timeout', 'poll_error', 'wrong_id', 'no_id']) {
    let clock = 0;
    const deleted = [];
    const channel = api.createConversationChannel({
      nowFn: () => clock, delay: async ms => { clock += ms; },
      call: async (method, body) => {
        if (method === 'CreateConversation') return mode === 'no_id' ? {} : { conversationId: 'ours' };
        if (method === 'DeleteConversation') { deleted.push(body.conversationId); return {}; }
        if (mode === 'poll_error') throw Error('unavailable');
        return asConversation(mode === 'wrong_id' ? 'some-user' : 'ours', 2);
      }
    });
    await assert.rejects(channel.invokeTrigger({ modelId: lite.modelId }));
    assert.ok(clock <= 20000);
    // Leave running or unverifiable conversations for a later tagged scan.
    assert.deepEqual(deleted, []);
  }
});

test('startup orphan recovery requires recorded ownership, a probe tag, an idle state and no evidence of reuse', async () => {
  const all = [
    asConversation('ours'), asConversation('busy', 'RUN_STATE_RUNNING'),
    asConversation('not-owned'), asConversation('changed', 1, { annotations: { tags: [tag], title: 'My notes' } }),
    asConversation('untagged', 1, { annotations: { title } }),
    asConversation('older', 1, { metadata: { tags: [tag] }, annotations: { title } })
  ];
  const owned = ['ours', 'busy', 'changed', 'untagged', 'older'];
  const deleted = [];
  const channel = api.createConversationChannel({ call: async (method, payload) => {
    if (method === 'ListConversations') { assert.deepEqual(payload.tags, [tag]); return { conversations: all }; }
    if (method === 'GetConversation') return all.find(c => c.id === payload.conversationId);
    if (method === 'DeleteConversation') deleted.push(payload.conversationId);
    return {};
  } });
  const result = await channel.cleanupOrphans(owned);
  assert.deepEqual(deleted, ['ours', 'older']);
  assert.deepEqual(result, deleted);
});

test('loopback Connect RPC permits only fixed services, negotiates the prefix on a read, and never retries a charged request', async () => {
  const { connectOrigin } = require('../lib/local-api');
  const host = 'http://127.0.0.1:31001';
  const paths = [];
  let status = 404;
  const sessionFetch = async (url, opts) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, host);
    if (endpoint.pathname === '/') return { status: 200, text: async () => 'window.__APP_CONFIG__ = {"csrfToken":"fixture-only"};' };
    paths.push(endpoint.pathname);
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers['Connect-Protocol-Version'], '1');
    assert.equal(opts.headers['x-codeium-csrf-token'], 'fixture-only');
    assert.equal(opts.redirect, 'error');
    return { status: paths.length === 1 ? 404 : status, text: async () => status === 200 ? '{}' : 'fixture error' };
  };
  const client = await connectOrigin(host, null, [host], { sessionFetch });
  status = 200;
  await client.callQuotaAutoStart('ListConversations', {});
  await client.callQuotaAutoStart('GetUserStatus', {});
  assert.deepEqual(paths, [
    '/product.v1.ConversationService/ListConversations',
    '/jetski.product.v1.ConversationService/ListConversations',
    '/exa.language_server_pb.LanguageServerService/GetUserStatus'
  ]);
  await assert.rejects(client.callQuotaAutoStart('NotAllowed', {}));
  await assert.rejects(client.callQuotaAutoStart('../CreateConversation', {}));
  assert.equal(paths.length, 3);
  for (status of [401, 403, 429, 404, 501]) {
    const prior = paths.length;
    await assert.rejects(client.callQuotaAutoStart('CreateConversation', { title, model: lite.modelId, prompt: [{ text: '只回复ok' }] }),
      error => error.status === status && !error.message.includes('fixture error'));
    assert.equal(paths.length, prior + 1);
    assert.equal(paths.at(-1), '/jetski.product.v1.ConversationService/CreateConversation');
  }
  await assert.rejects(connectOrigin('https://example.invalid', null, [], { sessionFetch }));
});

test('packaged VSIX contains meter-quota-autostart.js as a standalone runtime dependency', () => {
  const { VSCODE_RUNTIME_FILES } = require('../scripts/build-vscode');
  assert.ok(VSCODE_RUNTIME_FILES.includes('meter-quota-autostart.js'));
});

const minute = 60000;
function controllerFixture(overrides = {}) {
  const stateDir = overrides.stateDir || fs.mkdtempSync(path.join(os.tmpdir(), 'quota-autostart-'));
  const log = { list: 0, send: [], verify: 0, waits: [] };
  let clock = now;
  const fresh = (edits = {}) => snapshot(full, full, { fetchedAtMs: clock, clientModelConfigs: [lite, haiku], ...edits });
  const deps = {
    stateDir, loadConfig: () => config, nowFn: () => clock,
    delay: async ms => { log.waits.push(ms); clock += ms; },
    listRunningConversations: async () => { log.list++; return []; },
    invokeTrigger: async item => { log.send.push(item.modelId); return { ok: true }; },
    fetchQuota: async () => { log.verify++; return fresh({ pools: { [main]: { buckets: { weekly: active } } } }); },
    ...overrides
  };
  const ctrl = api.createQuotaAutoStartController(deps);
  return { ctrl, log, deps, stateDir, fresh, advance: ms => { clock += ms; }, evaluate: edits => ctrl.evaluateAndTrigger(fresh(edits)) };
}

test('off means no state or I/O, dry-run does not send, and a busy or unknown session defers without spending retries', async () => {
  const off = controllerFixture({ loadConfig: () => ({ fiveHourEnabled: true }) });
  assert.equal((await off.evaluate()).skipped, 'weekly_disabled');
  assert.deepEqual(fs.readdirSync(off.stateDir), []);
  assert.equal(off.log.list + off.log.send.length + off.log.verify, 0);
  const preview = controllerFixture();
  const dry = await preview.ctrl.dryRunCheck(preview.fresh());
  assert.equal(dry.targets[0].modelId, lite.modelId);
  assert.equal(dry.targets[0].windowKey, 'weekly');
  assert.equal(preview.log.list + preview.log.send.length + preview.log.verify, 0);
  assert.deepEqual(fs.readdirSync(preview.stateDir), []);
  for (const running of [[asConversation('user', 'RUN_STATE_RUNNING')], null, true]) {
    const busy = controllerFixture({ listRunningConversations: async () => running });
    assert.match((await busy.evaluate()).results[0].skipped, /busy|unknown/);
    assert.equal(busy.log.send.length, 0);
    assert.deepEqual(busy.ctrl.getStatus().cooldowns, []);
  }
});

test('concurrent and restarted instances reserve before sending once and verify only after 15 seconds', async () => {
  const c = controllerFixture();
  const second = api.createQuotaAutoStartController(c.deps);
  const fired = await Promise.all([c.evaluate(), c.evaluate(), second.evaluateAndTrigger(c.fresh())]);
  assert.equal(fired.filter(r => r.results?.[0]?.verified).length, 1);
  assert.deepEqual(c.log.send, [lite.modelId]);
  assert.equal(c.log.verify, 1);
  assert.deepEqual(c.log.waits, [15000]);
  const status = c.ctrl.getStatus();
  assert.equal(status.audit.length, 1);
  assert.equal(status.audit[0].verified, true);
  assert.equal(status.audit[0].windowKey, 'weekly');
  assert.equal(status.audit[0].durationMs, 15000);
  assert.ok(!JSON.stringify(status).includes(account));
  const reread = api.createQuotaAutoStartController(c.deps);
  assert.equal((await reread.evaluateAndTrigger(c.fresh())).results[0].skipped, 'cooldown');
  assert.equal(c.log.send.length, 1);
  assert.ok(fs.existsSync(path.join(c.stateDir, 'quota_autostart_state_v1.json')));
});

test('no progress twice opens a six-hour breaker, with state across reloads and explicit retry after expiry', async () => {
  const c = controllerFixture({ fetchQuota: async () => c.fresh() });
  assert.equal((await c.evaluate()).results[0].result, 'not_started');
  c.advance(29 * minute);
  assert.equal((await c.evaluate()).results[0].skipped, 'cooldown');
  c.advance(minute);
  const restarted = api.createQuotaAutoStartController(c.deps);
  const next = await restarted.evaluateAndTrigger(c.fresh());
  assert.equal(next.results[0].result, 'reset_time_not_advanced_after_retries');
  assert.equal(c.log.send.length, 2);
  c.advance(359 * minute);
  assert.equal((await c.evaluate()).results[0].skipped, 'circuit_open');
  c.advance(minute);
  assert.equal((await c.evaluate()).results[0].result, 'not_started');
  assert.equal(c.log.send.length, 3);
});

test('HTTP and account stops are immediate, persistent, account-wide and cannot be cleared by a normal cooldown reset', async () => {
  for (const status of [401, 403, 429]) {
    let sent = 0;
    const c = controllerFixture({
      loadConfig: () => ({ ...config, enabledPools: [main, third] }),
      invokeTrigger: async () => { sent++; throw Object.assign(Error('private response user@example.invalid'), { status }); }
    });
    const snap = c.fresh();
    snap.pools[third] = { buckets: { weekly: full } };
    assert.equal((await c.ctrl.evaluateAndTrigger(snap)).results[0].result, 'http_' + status);
    assert.equal(sent, 1);
    c.ctrl.clearCooldown(account);
    assert.equal((await c.ctrl.evaluateAndTrigger(snap)).results[0].skipped, 'account_blocked');
    assert.equal(sent, 1);
    assert.equal(c.log.verify, 0);
    assert.ok(!fs.readFileSync(path.join(c.stateDir, 'quota_autostart_state_v1.json'), 'utf8').includes('private response'));
  }
  for (const flag of [{ suspended: true }, { status: 'validation_required' }, { authInvalid: true }]) {
    const c = controllerFixture();
    assert.equal((await c.evaluate(flag)).skipped, 'account_blocked');
    assert.equal((await c.evaluate()).results[0].skipped, 'account_blocked');
    assert.equal(c.log.list + c.log.send.length + c.log.verify, 0);
  }
});

test('revoked consent, stale snapshots, unknown models and an unverified alternative channel cannot send', async () => {
  let allow = true;
  const c = controllerFixture({
    loadConfig: () => allow ? config : {},
    listRunningConversations: async () => { allow = false; return []; }
  });
  await c.evaluate();
  assert.equal(c.log.send.length, 0);
  const stale = controllerFixture();
  await stale.evaluate({ fetchedAtMs: now - 3600000 });
  assert.equal(stale.log.send.length, 0);
  const blank = controllerFixture();
  assert.equal((await blank.evaluate({ clientModelConfigs: [haiku] })).results[0].skipped, 'no_eligible_model_in_pool');
  assert.equal((await blank.evaluate()).results[0].skipped, 'cooldown');
  assert.equal(blank.log.send.length, 0);
  assert.equal(blank.ctrl.getStatus().audit[0].result, 'no_eligible_model_in_pool');
  const optional = controllerFixture({ loadConfig: () => ({ ...config, channel: 'get_model_response' }) });
  assert.equal((await optional.evaluate()).results[0].skipped, 'channel_unverified');
  assert.equal(optional.log.send.length, 0);
});

test('manual clear is scope limited, preserves other accounts and the last 30 redacted attempts', async () => {
  const c = controllerFixture();
  await c.evaluate({ accountScopeKey: other });
  await c.evaluate();
  c.ctrl.clearCooldown(account);
  assert.equal(c.ctrl.getStatus().cooldowns.length, 1);
  for (let i = 0; i < 31; i++) {
    const item = await c.evaluate({ email: 'someone@example.invalid' });
    assert.equal(item.results[0].verified, true);
    c.ctrl.clearCooldown(account);
  }
  const status = c.ctrl.getStatus();
  assert.equal(status.audit.length, 30);
  assert.equal(JSON.stringify(status).includes('@'), false);
  assert.ok(status.audit[0].atMs > status.audit.at(-1).atMs);
  assert.equal((await c.evaluate({ accountScopeKey: other })).results[0].skipped, 'cooldown');
});

test('a crash leaves a durable ownership record and cleanup only runs for the same safe account', async () => {
  const c = controllerFixture({
    invokeTrigger: async ({ onCreated }) => { onCreated('owned-1'); throw new Error('lost transport'); }
  });
  await c.evaluate();
  assert.equal(c.ctrl.getStatus().pendingCleanup, 1);
  const cleaned = [];
  const ctrl = api.createQuotaAutoStartController({
    ...c.deps, cleanupOrphans: async ids => { cleaned.push(...ids); return ids; }
  });
  await ctrl.cleanupOrphanProbeConversations(other);
  assert.deepEqual(cleaned, []);
  await ctrl.cleanupOrphanProbeConversations(account);
  assert.deepEqual(cleaned, ['owned-1']);
  assert.equal(ctrl.getStatus().pendingCleanup, 0);
  await ctrl.cleanupOrphanProbeConversations(account);
  assert.deepEqual(cleaned, ['owned-1']);
});

test('unreadable state fails closed, and release during a delayed verification does not fetch again', async () => {
  const c = controllerFixture();
  fs.writeFileSync(path.join(c.stateDir, 'quota_autostart_state_v1.json'), '{"bad":');
  assert.equal((await c.evaluate()).ok, false);
  assert.equal(c.log.send.length, 0);
  const d = controllerFixture({ delay: async () => d.ctrl.dispose() });
  const result = await d.evaluate();
  assert.equal(result.results[0].result, 'verification_cancelled');
  assert.equal(d.log.verify, 0);
});

const collector = require('../lib/meter-collector');
test('collector saves a strictly sanitized opt-in section, round trips either settings shape and preserves unrelated gates', () => {
  const opts = { stateDir: fs.mkdtempSync(path.join(os.tmpdir(), 'quota-prefs-')) };
  const settings = () => collector.getPluginSettings(opts);
  assert.equal(settings().quotaAutoStart.weeklyEnabled, false);
  const save = patch => collector.savePluginSettings(patch, opts);
  assert.ok(save({ autoQuotaRefreshEnabled: false, quotaAutoStart: { ...config, invalid: 'strip', maxAttemptsPerCycle: 10 } }).ok);
  assert.deepEqual(settings().quotaAutoStart, { ...api.normalizeQuotaAutoStartConfig(config), maxAttemptsPerCycle: 3 });
  assert.deepEqual(settings().quotaAutoStart, settings().uiPreferences.quotaAutoStart);
  assert.ok(save({ uiPreferences: { quotaAutoStart: { ...config, weeklyEnabled: false } } }).ok);
  assert.equal(settings().quotaAutoStart.fiveHourEnabled, false);
  assert.equal(settings().autoQuotaRefreshEnabled, false);
  assert.equal(settings().quotaAutoStart.invalid, undefined);
});

test('the three action bridges agree on status, reject remote frames and arbitrary trigger or storage requests', async t => {
  const previousAgDir = process.env.AG_DIR;
  const previousStateDir = process.env.AG_METER_STATE_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-autostart-bridge-'));
  process.env.AG_DIR = tmpDir;
  process.env.AG_METER_STATE_DIR = tmpDir;
  t.after(() => {
    if (previousAgDir === undefined) delete process.env.AG_DIR; else process.env.AG_DIR = previousAgDir;
    if (previousStateDir === undefined) delete process.env.AG_METER_STATE_DIR; else process.env.AG_METER_STATE_DIR = previousStateDir;
  });
  const { registerMeterIpcHandlers } = require('../lib/meter-main');
  const { generateMeterPreloadCode } = require('../lib/modular-installer');
  const { createLiveRequestHandler } = require('../lib/live-host');
  const { createIdeBridge } = require('../lib/ide-bridge');
  const { createServer } = require('node:http');
  const origin = 'http://127.0.0.1:49999';
  const frame = { url: origin };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  const handlers = new Map();
  registerMeterIpcHandlers({ handle: (key, handler) => handlers.set(key, handler) });
  const handler = handlers.get('context-meter:quota-autostart-action');
  assert.equal(typeof handler, 'function');
  assert.match(generateMeterPreloadCode(), /quotaAutoStartAction:.*context-meter:quota-autostart-action/);
  await assert.rejects(handler({ ...event, senderFrame: { url: origin } }, { action: 'status' }));
  const read = { action: 'status', stateDir: 'ignored', origin: 'https://example.invalid' };
  const status = await handler(event, read);
  assert.equal(status.ok, true);
  assert.equal(status.config.weeklyEnabled, false);
  assert.equal((await handler(event, { action: 'dry_run' })).skipped, 'weekly_disabled');
  assert.equal((await handler(event, { action: 'trigger' })).ok, false);
  const ide = createIdeBridge({
    daemonDir: tmpDir,
    homeDir: tmpDir,
    discoverLiveDaemonHubs: () => [],
    inspectProcessCommandLines: () => []
  });
  t.after(() => ide.dispose());
  const key = 'test-bridge';
  const server = createServer(createLiveRequestHandler({
    api: { origin, call: async () => ({}) }, secret: key, getAllowedOrigins: () => [origin]
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (route, payload, code = key) => fetch('http://127.0.0.1:' + server.address().port + route, {
    method: 'POST', body: JSON.stringify(payload), headers: {
      Origin: origin, 'Content-Type': 'application/json', 'X-AG-Context-Token': code
    }
  });
  const route = '/quota-autostart-action';
  assert.equal(ide.capabilities.quotaAutoStart, true);
  assert.deepEqual(await ide.dispatch(route, read), status);
  assert.equal((await post(route, read, 'bad')).ok, false);
  assert.deepEqual(await (await post(route, read)).json(), status);
  assert.equal((await (await post(route, { action: 'trigger' })).json()).ok, false);
  assert.equal((await ide.dispatch(route, { action: 'clear_cooldown', accountScopeKey: account })).ok, false);
});

function hostFixture(t, overrides = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-host-'));
  const opts = { agDir: stateDir, stateDir, nowFn: () => now, origin: 'http://127.0.0.1:42282' };
  const timers = new Set();
  const log = [];
  const email = 'probe@example.invalid';
  const session = { email, isActive: true };
  const user = { email, cascadeModelConfigData: { clientModelConfigs: [lite, flash] } };
  const bucket = { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 1 };
  const group = { groupId: 'gemini', displayName: 'Gemini Pro & Flash', buckets: [bucket] };
  const replies = {
    GetUserStatus: () => ({ userStatus: user }),
    RetrieveUserQuotaSummary: () => ({ response: { groups: [group] } }),
    ListConversations: () => ({}),
    CreateConversation: () => {
      bucket.resetTime = new Date(now + 86400000).toISOString();
      return { conversation: { id: 'test-only' } };
    },
    GetConversation: () => ({ conversation: asConversation('test-only', 1) }),
    DeleteConversation: () => ({})
  };
  const host = collector.startQuotaAutoStartHost({
    ...opts, getOrigins: () => [opts.origin], resolveActive: () => session,
    nowFn: () => now,
    setTimer(fn, ms) { const h = { fn, ms }; timers.add(h); return h; },
    clearTimer: h => timers.delete(h),
    delay: async ms => log.push(['wait', ms]),
    connect: async params => {
      assert.equal(params.origin, opts.origin);
      assert.equal(params.allowDaemonFallback, false);
      return {
        origin: opts.origin,
        callQuotaAutoStart: async (method, body) => {
          log.push([method, body]);
          return replies[method](body);
        }
      };
    },
    ...overrides
  });
  t.after(() => host.dispose());
  const save = cfg => assert.equal(collector.savePluginSettings({ quotaAutoStart: cfg }, opts).ok, true);
  const action = (action, more = {}) => collector.quotaAutoStartAction({ action, ...more }, opts);
  return { session, user, bucket, group, opts, timers, log, replies, host, save, action };
}

test('a persisted pending attempt falls back to cooldown after its two-minute lease', async () => {
  const c = controllerFixture();
  const file = path.join(c.stateDir, api.QUOTA_AUTOSTART_STATE_FILE);
  const entry = {
    nonce: 'persistent-attempt', reason: 'pending', attempts: 1,
    untilMs: now + 30 * minute, leaseUntilMs: now + 2 * minute, sentAtMs: now
  };
  fs.writeFileSync(file, JSON.stringify({
    schemaVersion: 1, blocks: {}, audit: [], orphans: [], windows: { [account + '/' + main + '/weekly']: entry }
  }));
  const state = () => c.ctrl.getStatus(account).summary?.pools[main].state;
  assert.equal(state(), 'in_flight');
  c.advance(3 * minute);
  assert.equal(state(), 'cooldown');
  c.advance(28 * minute);
  assert.equal(state(), 'armed');
  assert.deepEqual(c.log.send, []);
});

test('host watcher starts on consent only, previews without sending, verifies live quota and stops on opt-out', async t => {
  const { host, action, save, log, timers, opts } = hostFixture(t);
  assert.equal(timers.size, 0);
  await host.check();
  assert.equal(log.length, 0);
  save({ ...config, enabledPools: [] });
  assert.equal(timers.size, 0);
  save(config);
  assert.equal(timers.size, 1);
  const preview = await action('dry_run', { origin: 'https://example.invalid', modelId: 'injected' });
  assert.equal(preview.targets[0].modelId, lite.modelId);
  assert.deepEqual(log.map(x => x[0]), ['GetUserStatus', 'RetrieveUserQuotaSummary']);
  const result = await host.check();
  assert.equal(result.results[0].verified, true);
  assert.deepEqual(log.filter(x => x[0] === 'CreateConversation').map(x => x[1].model), [lite.modelId]);
  assert.deepEqual(log.slice(-4).map(x => x[0]), ['DeleteConversation', 'wait', 'GetUserStatus', 'RetrieveUserQuotaSummary']);
  assert.equal(log.at(-3)[1], 15000);
  assert.equal((await action('status')).audit[0].verified, true);
  assert.ok((await action('clear_cooldown')).ok);
  assert.deepEqual((await action('status')).cooldowns, []);
  const count = log.length;
  save({});
  assert.equal(timers.size, 0);
  await host.check();
  assert.equal(log.length, count);
  assert.equal((await collector.quotaAutoStartAction({ action: 'dry_run' }, opts)).skipped, 'weekly_disabled');
});

test('host watcher rejects mismatched identity, stale origin, user activity, changed settings and blocked accounts', async t => {
  for (const reason of ['identity', 'origin', 'busy', 'optout', 'suspended', 'switched', 'rate', 'unavailable', 'disabled']) {
    const { host, session, save, log, user, replies, bucket, action } = hostFixture(t);
    save(config);
    if (reason === 'identity') user.email = 'someone-else@example.invalid';
    if (reason === 'suspended') session.suspended = true;
    if (reason === 'rate') replies.GetUserStatus = () => { throw Object.assign(Error('denied'), { status: 429 }); };
    if (reason === 'unavailable') replies.RetrieveUserQuotaSummary = () => ({});
    if (reason === 'disabled') bucket.disabled = true;
    replies.ListConversations = () => {
      if (reason === 'optout') save({});
      if (reason === 'switched') user.email = 'different@example.invalid';
      return { conversations: reason === 'busy' ? [{ state: { runState: 'RUN_STATE_RUNNING' } }] : [] };
    };
    if (reason === 'origin') await host.action('dry_run', 'http://127.0.0.1:10000');
    else await host.check();
    assert.ok(!log.some(x => x[0] === 'CreateConversation'), reason);
    if (reason === 'suspended' || reason === 'origin') assert.equal(log.length, 0);
    if (reason === 'rate' || reason === 'suspended') {
      assert.equal((await action('status')).cooldowns.length, 1);
      const before = log.length;
      await host.check();
      assert.equal(log.length, before);
    }
    host.dispose();
  }
});


test('scheduled and observed checks share the same reservation, account and async generation guard', async t => {
  let generating = true;
  const { host, save, log, timers, opts, user, group, action } = hostFixture(t, { isGenerating: async () => generating });
  const data = { fetchedAtMs: now, userStatusRes: { userStatus: user }, quotaSummaryRes: { groups: [group] },
    accountScopeKey: collector.buildAccountScopeKey(user.email) };
  save(config);
  assert.equal((await host.check()).results[0].skipped, 'user_busy');
  assert.ok(!log.some(x => x[0] === 'CreateConversation'));
  generating = false;
  await host.observe(opts.origin, { ...data, fetchedAtMs: now - 200000 });
  await host.observe(opts.origin, { ...data, accountScopeKey: other });
  assert.ok(!log.some(x => x[0] === 'CreateConversation'));
  await Promise.all([host.observe(opts.origin, data), host.check()]);
  assert.equal(log.filter(x => x[0] === 'CreateConversation').length, 1);
  const timer = [...timers][0];
  timers.delete(timer);
  await timer.fn();
  assert.equal([...timers][0].ms, 1800000);
  assert.equal((await action('status')).audit.length, 1);
  host.dispose();
  assert.equal(timers.size, 0);
});

test('each host owns its watcher lifecycle, Electron reads the live generation guard', () => {
  const src = file => fs.readFileSync(path.join(__dirname, '../lib', file), 'utf8');
  assert.match(src('meter-main.js'), /startQuotaAutoStartHost\([\s\S]*?isGenerating:[\s\S]*?before-quit[\s\S]*?quotaAutoStartHost\?\.dispose/);
  assert.match(src('ide-bridge.js'), /startQuotaAutoStartHost\([\s\S]*?function dispose\(\)[\s\S]*?quotaAutoStartHost\.dispose/);
  assert.equal((src('live-host.js').match(/startQuotaAutoStartHost\(/g) || []).length, 2);
});


test('settings render enforces the 7D dependency on both aria-checked and native disabled', () => {
  const ui = require('../src/renderer/context-settings-ui');
  const html = ui.buildNativeSettingsPageHtml();
  assert.ok(html.includes('id="ag-ns-row-quotaAutoStartWeekly"'));
  for (const key of [main, third, carbon]) assert.ok(html.includes('data-quota-pool="' + key + '"'));
  const values = new Map([['data-ag-ns-switch', 'quotaAutoStartFive']]);
  const five = {
    getAttribute: k => values.get(k), setAttribute: (k, v) => values.set(k, v),
    removeAttribute: k => values.delete(k), classList: { toggle() {}, remove() {} }, closest: () => null
  };
  const container = {
    querySelectorAll: sel => sel === '[data-ag-ns-switch]' ? [five] : [],
    querySelector: () => null
  };
  const root = { getElementById: id => id === 'ag-ns-root' ? container : null };
  for (const weekly of [false, true, false]) {
    ui.renderContextSettingsUI(root, {
      settings: { quotaAutoStartWeekly: weekly, quotaAutoStartFive: true }
    });
    assert.equal(five.disabled, !weekly);
    assert.equal(values.get('aria-checked'), String(weekly));
  }
});


test('revocation in the final asynchronous generation guard prevents the billable RPC', async t => {
  let guard = 0;
  const { host, log, save } = hostFixture(t, { isGenerating: async () => {
    if (++guard === 3) save({});
    return false;
  } });
  save(config);
  await host.check();
  assert.equal(guard, 3);
  assert.equal(log.some(x => x[0] === 'CreateConversation'), false);
});

test('a second pool that became active by verification time is never charged again', async () => {
  const pools = { [main]: { buckets: { weekly: full } }, [third]: { buckets: { weekly: full } } };
  const c = controllerFixture({
    loadConfig: () => ({ ...config, enabledPools: [main, third] }),
    fetchQuota: async () => c.fresh({ pools: { [main]: { buckets: { weekly: active } }, [third]: { buckets: { weekly: active } } } })
  });
  await c.evaluate({ pools });
  assert.deepEqual(c.log.send, [lite.modelId]);
});

test('an account stop survives a second exception during cleanup and prevents other pools', async () => {
  for (const [poll, remove, expected] of [[429, 500, 429], [500, 401, 401], [403, 502, 403]]) {
    let sent = 0, polls = 0;
    const channel = api.createConversationChannel({
      delay: async () => {}, nowFn: () => now,
      call: async method => {
        if (method === 'CreateConversation') return { id: 'fake-' + (++sent) };
        if (method === 'GetConversation' && ++polls > 1) return asConversation('fake-1');
        throw Object.assign(Error('synthetic'), { status: method === 'GetConversation' ? poll : remove });
      }
    });
    const c = controllerFixture({
      loadConfig: () => ({ ...config, enabledPools: [main, third] }),
      invokeTrigger: channel.invokeTrigger
    });
    const snap = c.fresh();
    snap.pools[third] = { buckets: { weekly: full } };
    const out = await c.ctrl.evaluateAndTrigger(snap);
    assert.equal(out.results[0].result, 'http_' + expected);
    assert.equal(sent, 1);
    assert.equal(c.ctrl.isBlocked(account), true);
    assert.equal(c.ctrl.getStatus().pendingCleanup, 1);
  }
});

test('explicit low-cost variants outrank advertised effort knobs that cannot be sent on this channel', () => {
  const models = ['high', 'low'].map(level => ({
    modelId: 'gemini-4-carbon-' + level, supportedThinkingLevels: ['HIGH', 'LOW', 'MINIMAL']
  }));
  assert.equal(api.selectMinimalModelForPool(models, carbon).modelId, models[1].modelId);
});


test('account manager remembers a required verification until a successful refresh', async () => {
  const { createAccountsManager } = require('../lib/meter-accounts');
  const email = 'validation@example.invalid';
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-validation-'));
  const setup = () => createAccountsManager({
    stateDir, credentialStore: {
      getPaths: () => ({}), readWindowsSystemCredential: () => null, readMacKeychainCredential: () => null
    },
    directBackupAccountQuotaQueryEnabled: true,
    fetch: async url => String(url).includes('loadCodeAssist')
      ? { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'mock-project' }) }
      : { ok: false, status: 403, text: async () => 'VALIDATION_REQUIRED' }
  });
  const mgr = setup();
  mgr.addAccountWithCredential({ email, accessToken: 'stub', refreshToken: 'stub', expiresAt: new Date(Date.now() + 3600000).toISOString() });
  const res = await mgr.refreshAccountQuota(email, { forceCloudCode: true });
  assert.equal(res.ok, false);
  const restored = setup();
  const view = () => restored.getOverviewState().accounts.find(a => a.email === email);
  assert.equal(view().authInvalid, false);
  assert.equal(view().validationRequired, true);
  const verified = await restored.refreshAccountQuota(email, { explicitVerify: true, mockQuotaSnapshot: { pools: [] } });
  assert.ok(verified.ok);
  assert.equal(view().validationRequired, false);
});

test('host blocks real suspended and validation aliases before listing or sending', async t => {
  for (const flags of [{ accountStatus: 'ACCOUNT_SUSPENDED' }, { isSuspended: true },
    { status: 'VALIDATION_REQUIRED' }, { code: 'AUTH_INVALID' }, { isValidationRequired: true }]) {
    const { user, host, log, save } = hostFixture(t);
    save(config);
    Object.assign(user, flags);
    await host.check();
    assert.deepEqual(log.map(x => x[0]), ['GetUserStatus']);
  }
});

test('a stale pool or 5H edit cannot reverse another window’s 7D opt-out', () => {
  const opts = { stateDir: fs.mkdtempSync(path.join(os.tmpdir(), 'quota-windows-')) };
  const save = quotaAutoStartPatch => collector.savePluginSettings({ quotaAutoStartPatch }, opts).uiPreferences.quotaAutoStart;
  collector.savePluginSettings({ quotaAutoStart: config }, opts);
  assert.equal(save({ weeklyEnabled: false }).weeklyEnabled, false);
  assert.equal(save({ fiveHourEnabled: true }).fiveHourEnabled, false);
  assert.deepEqual(save({ poolKey: third, selected: true }).enabledPools, [main]);
  assert.equal(save({ fiveHourEnabled: false }).weeklyEnabled, false);
  assert.equal(save({ weeklyEnabled: true }).fiveHourEnabled, false);
  assert.deepEqual(save({ poolKey: third, selected: true }).enabledPools, [main, third]);
  assert.deepEqual(save({ poolKey: main, selected: false }).enabledPools, [third]);
});


test('an account stop on the final status check blocks later polls too', async t => {
  const { host, save, log, replies, user, action } = hostFixture(t);
  save(config);
  let reads = 0;
  replies.GetUserStatus = () => ({ userStatus: { ...user, suspended: ++reads === 2 } });
  await host.check();
  await host.check();
  assert.equal((await action('status')).cooldowns[0]?.reason, 'account_blocked');
  assert.equal(reads, 2);
  assert.ok(!log.some(x => x[0] === 'CreateConversation'));
});

test('all model aliases and declared pools must agree with the charged pool', () => {
  for (const candidate of [
    { modelId: 'claude-sonnet-5', label: 'Gemini Flash' },
    { ...flash, sharedGroupKey: main, poolKey: third },
    { ...flash, quota_pool_key: third }, { ...flash, shared_group_key: carbon },
    { ...flash, modelOrAlias: { model: 'claude-opus' } },
    { ...flash, model_id: 'gemini-4-carbon-low' },
    { ...flash, is_custom: true }, { ...flash, is_external: true },
    { modelId: 'deepseek-v3', label: flash.label }, { modelId: 'deepseek-v3', poolKey: main }
  ]) assert.equal(api.selectMinimalModelForPool([candidate], main), null);
});

test('malformed state maps, broken reservations and untrusted audit records fail closed', async () => {
  const key = [account, main, 'weekly'].join('/');
  for (const damage of [
    { windows: [] }, { blocks: [] }, { windows: { [key]: {} } },
    { blocks: { [account]: { untilMs: 'later' } } },
    { orphans: [{ id: 'unrelated' }] }, { audit: [{ account: 'hidden@example.invalid' }] }
  ]) {
    const c = controllerFixture();
    const data = { schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [], ...damage };
    fs.writeFileSync(path.join(c.stateDir, 'quota_autostart_state_v1.json'), JSON.stringify(data));
    await c.evaluate();
    await c.evaluate();
    assert.equal(c.log.send.length, 0);
    assert.equal(c.ctrl.getStatus().ok, false);
  }
});


test('a delayed settings response cannot mask the saved quotaAutoStartWeekly consent', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/renderer/main.js'), 'utf8');
  const start = main.indexOf('const quotaProbePools = [');
  const end = main.indexOf('const VALID_AUTO_QUOTA_INTERVAL_MINS =', start);
  assert.ok(start > 0 && end > start);
  const consent = require('node:vm').runInNewContext(
    'let userActionSeq=0;\n' + main.slice(start, end) + '\n({ save: changeQuotaAutoStart, revision: () => userActionSeq })', {
      syncHostSettingsUi() {},
      saveSettingsPayloadBridge: () => waitForSave
    });
  let finish;
  const waitForSave = new Promise(resolve => { finish = resolve; });
  const before = consent.revision();
  const pending = consent.save('quotaAutoStartWeekly', true);
  const during = consent.revision();
  finish({ ok: true, uiPreferences: { quotaAutoStart: { weeklyEnabled: true }, scheduledQuotaSnapshotEnabled: true } });
  await pending;
  // restoreSettingsFromHost discards receipts predating a user action.
  assert.ok(during > before && consent.revision() > during);
});


test('a crash during the last attempted dispatch preserves the six-hour stop, even across a manual cooldown reset', async () => {
  let sent = 0;
  let done;
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const c = controllerFixture({
    loadConfig: () => ({ ...config, maxAttemptsPerCycle: 1 }),
    invokeTrigger: () => {
      sent++;
      if (sent > 1) return { ok: true };
      started();
      return new Promise(resolve => { done = resolve; });
    }
  });
  const pending = c.evaluate();
  await ready;
  try {
    const restarted = api.createQuotaAutoStartController(c.deps);
    c.advance(31 * minute);
    restarted.clearCooldown(account);
    const retry = await restarted.evaluateAndTrigger(c.fresh());
    assert.equal(sent, 1);
    assert.match(retry.results[0].skipped, /circuit_open|cooldown/);
    c.advance(330 * minute);
    assert.equal((await restarted.evaluateAndTrigger(c.fresh())).results[0].verified, true);
    assert.equal(sent, 2);
  } finally {
    done({ ok: true });
    await pending;
  }
});

test('opt-out by a separate host stops periodic reads before account discovery', async t => {
  let reads = 0;
  const { host, save, log } = hostFixture(t, { resolveActive: () => {
    reads++;
    return { email: 'probe@example.invalid', isActive: true };
  } });
  save(config);
  const data = JSON.parse(fs.readFileSync(host.settingsPath, 'utf8'));
  data.uiPreferences.quotaAutoStart.weeklyEnabled = false;
  fs.writeFileSync(host.settingsPath, JSON.stringify(data));
  assert.equal((await host.check()).skipped, 'weekly_disabled');
  assert.equal(reads, 0);
  assert.deepEqual(log, []);
});

test('the 7D switch discloses quota, account and billing risks', () => {
  const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const label = source('src/renderer/i18n.js').split('\n').find(s => s.includes("'ns.qStart.desc':"));
  assert.ok(label.includes('默认关闭') && label.includes('Google 风控') && label.includes('额度') && label.includes('费用'));
  assert.ok(label.includes('Off by default') && label.includes('rate limits'));
});

test('legacy external IDs, opaque aliases and plain GPT cannot be authorized by a native-looking label', () => {
  const old = 'custom-hermes-node-gpt-6-3-astra-abc-medium';
  for (const [model, pool] of [
    [{ modelId: old, label: 'GPT 6.3 Astra' }, third],
    [{ modelId: 'cv-0123456789abcdef0123', label: 'Gemini Flash' }, main],
    [{ modelId: 'gpt-6.3-astra', label: 'GPT-OSS 120B' }, third],
    [{ modelId: 'unknown-route', label: 'Gemini Flash' }, main],
    [{ ...lite, modelOrAlias: { model: old } }, main],
    [{ ...lite, authMode: 'api_key' }, main]
  ]) assert.equal(api.selectMinimalModelForPool([model], pool), null);
});

test('custom and retired placeholders stay outside probes, including a slot reassigned during preflight', async t => {
  for (const when of ['before', 'during', 'unreadable']) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-provider-')), 'models.json');
    const { host, user, log, replies, save } = hostFixture(t, { customModelsFile: file });
    const write = () => fs.writeFileSync(file, JSON.stringify({
      providers: [{ id: 'test', models: [{ id: 'x', slot: 318 }] }],
      retiredPricing: [{ id: 'retired', slot: 319 }]
    }), { mode: 0o600 });
    user.cascadeModelConfigData.clientModelConfigs = [318, 319].map(n => ({
      modelId: 'MODEL_PLACEHOLDER_M' + n, label: 'Gemini 3.8 Flash', poolKey: main
    }));
    if (when === 'before') write();
    if (when === 'during') replies.ListConversations = () => { write(); return {}; };
    if (when === 'unreadable') fs.writeFileSync(file, '{', { mode: 0o600 });
    save(config);
    await host.check();
    if (when === 'during') assert.ok(log.some(x => x[0] === 'ListConversations'));
    assert.ok(!log.some(x => x[0] === 'CreateConversation'), when);
  }
});

test('a pending account switch, conflicting timer or 24 hour placeholder cannot trigger a probe', async t => {
  const session = { email: 'probe@example.invalid', isActive: true };
  const manager = { getOverviewState: () => ({ accounts: [session], switchInProgress: true }), isSwitchInFlight: () => true };
  t.mock.method(require('../lib/meter-accounts'), 'getSharedAccountsManager', () => manager);
  const racing = hostFixture(t, { resolveActive: undefined });
  racing.save(config);
  await racing.host.check();
  assert.deepEqual(racing.log, []);
  for (const extra of [
    { bucketId: 'gemini-daily', window: '24_hours' },
    { bucketId: 'gemini-weekly', window: 'weekly' },
    { bucketId: 'gemini-5h', window: '5h' }
  ]) {
    const { group, bucket, log, save, host } = hostFixture(t);
    Object.assign(bucket, { remainingFraction: .8, resetTime: new Date(now + 86400000).toISOString() });
    group.buckets.push({ ...bucket, window: '5h', bucketId: 'gemini-5h' });
    group.buckets.push({ ...extra, remainingFraction: 1 });
    save(config);
    await host.check();
    assert.ok(!log.some(x => x[0] === 'CreateConversation'), extra.bucketId);
  }
});

test('a probe renamed by the user and a revoked cleanup are preserved', async t => {
  for (const trigger of ['renamed', 'withdrawn', 'orphan']) {
    const { save, replies, log, host, action } = hostFixture(t);
    save(config);
    if (trigger === 'orphan') {
      replies.DeleteConversation = () => { throw Error('offline'); };
      await host.check();
      log.length = 0;
      replies.ListConversations = () => ({ conversations: [asConversation('test-only')] });
      replies.DeleteConversation = () => ({});
    }
    replies.GetConversation = () => {
      if (trigger !== 'renamed') save({});
      return asConversation('test-only', 1, trigger === 'renamed' ? { title: 'My chat', annotations: { title: 'My chat', tags: [tag] } } : {});
    };
    await host.check();
    assert.ok(log.some(x => x[0] === 'GetConversation'));
    assert.ok(!log.some(x => x[0] === 'DeleteConversation'), trigger);
    assert.equal((await action('status')).pendingCleanup, trigger === 'renamed' ? 0 : 1);
  }
});

test('IDE background quota work pins daemon authentication to its chosen live origin', async t => {
  const localApi = require('../lib/local-api');
  const { createIdeBridge } = require('../lib/ide-bridge');
  let captured;
  t.mock.method(collector, 'startQuotaAutoStartHost', options => {
    captured = options;
    return { dispose() {} };
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-ide-'));
  const origin = 'http://127.0.0.1:43321';
  const requests = [];
  fs.writeFileSync(path.join(root, 'hub_test.json'), JSON.stringify({
    httpPort: 43321, csrfToken: 'fixture-local', pid: process.pid
  }));
  fs.writeFileSync(path.join(root, 'ls_test.json'), JSON.stringify({
    httpPort: 43322, csrfToken: 'fixture-other', pid: process.pid
  }));
  const bridge = createIdeBridge({ daemonDir: root, isPidAlive: pid => pid === process.pid, connect: async opts => {
    assert.equal(opts.allowDaemonFallback, false);
    assert.ok(!await opts.resolveCsrfToken('http://127.0.0.1:43322'));
    return localApi.connect({ ...opts, authBootstrap: null, sessionFetch: async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, origin);
      if (endpoint.pathname === '/') return { status: 404, text: async () => '' };
      requests.push([endpoint.pathname, init.headers['x-codeium-csrf-token']]);
      return { status: 200, text: async () => '{}' };
    } });
  } });
  t.after(() => bridge.dispose());
  const client = await captured.connect({ origin });
  assert.equal(client.origin, origin);
  await client.callQuotaAutoStart('GetUserStatus', {});
  assert.deepEqual(requests, [['/exa.language_server_pb.LanguageServerService/GetUserStatus', 'fixture-local']]);
  await assert.rejects(captured.connect({ origin: 'https://example.invalid' }));
});


test('partial orphan cleanup persists each acknowledgement before the next failed operation', async () => {
  const c = controllerFixture({ invokeTrigger: async ({ onCreated }) => {
    onCreated('first');
    onCreated('second');
    throw Error('previous session');
  } });
  await c.evaluate();
  const attempted = [];
  const channel = api.createConversationChannel({ call: async (method, body) => {
    if (method === 'ListConversations') return { conversations: ['first', 'second'].map(id => asConversation(id)) };
    if (method === 'GetConversation') return asConversation(body.conversationId);
    attempted.push(body.conversationId);
    if (body.conversationId === 'second') throw Error('connection lost');
    return {};
  } });
  const result = await c.ctrl.cleanupOrphanProbeConversations(account, channel.cleanupOrphans);
  assert.equal(result.removed, 1);
  assert.equal(c.ctrl.getStatus().pendingCleanup, 1);
  await c.ctrl.cleanupOrphanProbeConversations(account, channel.cleanupOrphans);
  assert.deepEqual(attempted, ['first', 'second', 'second']);
});

test('prefer the lightest eligible family before comparing effort among similar variants', () => {
  const select = (pool, ...models) => api.selectMinimalModelForPool(models.map(modelId => ({ modelId })), pool)?.modelId;
  const gpt = 'gpt-oss-120b-medium';
  const sonnet = 'claude-sonnet-5-5-thinking';
  const opus = ['claude-opus-5-5', 'claude-opus-5-5-thinking'];
  assert.equal(select(third, gpt, sonnet, ...opus), gpt);
  assert.equal(select(third, sonnet, ...opus), sonnet);
  assert.equal(select(third, 'claude_haiku', sonnet, ...opus), 'claude_haiku');
  assert.equal(select(third, 'gpt-oss-120b-high', 'claude-haiku'), 'claude-haiku');
  assert.equal(select(main, 'gemini-4-hydrogen-medium', 'gemini-4-neon'), 'gemini-4-hydrogen-medium');
  const entries = [{ ...lite, externalProvider: true }, flash];
  assert.equal(api.selectMinimalModelForPool(entries, main, null, cfg => !!cfg.externalProvider).modelId, flash.modelId);
});

test('separate windows resynchronize opt-in and timer state on actions, observations and polls', async t => {
  const { host, save, action, timers, log, opts, user, group } = hostFixture(t);
  save({});
  const persist = cfg => {
    const data = JSON.parse(fs.readFileSync(host.settingsPath, 'utf8'));
    data.uiPreferences.quotaAutoStart = cfg;
    fs.writeFileSync(host.settingsPath, JSON.stringify(data));
  };
  persist(config);
  const preview = await action('dry_run');
  assert.equal(preview.ok, true);
  assert.equal(preview.targets[0].modelId, lite.modelId);
  assert.equal(timers.size, 1);
  assert.ok(!log.some(([name]) => name === 'CreateConversation'));
  persist({});
  await host.check();
  assert.equal(timers.size, 0);
  persist(config);
  const data = { fetchedAtMs: now, userStatusRes: { userStatus: user }, quotaSummaryRes: { groups: [group] },
    accountScopeKey: collector.buildAccountScopeKey(user.email) };
  await host.observe(opts.origin, data);
  assert.equal(timers.size, 1);
  assert.equal(log.filter(([name]) => name === 'CreateConversation').length, 1);
  persist({});
  await action('status');
  assert.equal(timers.size, 0);
});

test('cleanup keeps a renamed or manually removed conversation out of the pending list without deleting it', async () => {
  const c = controllerFixture({ invokeTrigger: async ({ onCreated }) => {
    for (const id of ['missing', 'renamed', 'running', 'late-edit']) onCreated(id);
    throw Error('crash');
  } });
  await c.evaluate();
  const changed = id => asConversation(id, 1, { annotations: { tags: [tag], title: 'Keep' } });
  const deleted = [];
  const channel = api.createConversationChannel({ call: async (method, body) => {
    if (method === 'ListConversations') return { conversations: [
      changed('renamed'), asConversation('running', 2), asConversation('late-edit')
    ] };
    if (method === 'GetConversation') return changed(body.conversationId);
    deleted.push(body.conversationId);
    return {};
  } });
  const report = await c.ctrl.cleanupOrphanProbeConversations(account, channel.cleanupOrphans);
  assert.equal(report.removed, 0);
  assert.deepEqual(deleted, []);
  assert.equal(c.ctrl.getStatus().pendingCleanup, 1);
});

test('transient cleanup failures still verify a started timer and reserve only the pending cleanup', async t => {
  const { host, replies, save, action, log } = hostFixture(t);
  save(config);
  replies.DeleteConversation = () => { throw Error('offline'); };
  const result = await host.check();
  assert.equal(result.results[0].verified, true);
  assert.equal(log.filter(([name, ms]) => name === 'wait' && ms === 15000).length, 1);
  const status = await action('status');
  assert.equal(status.pendingCleanup, 1);
  assert.equal(status.audit[0].result, 'verified');
  assert.equal(log.filter(([name]) => name === 'CreateConversation').length, 1);
});

test('dry-run reports an active account stop without rechecking the host', async t => {
  const { host, replies, save, action, log } = hostFixture(t);
  save(config);
  replies.GetUserStatus = () => { throw Object.assign(Error('throttle'), { status: 429 }); };
  await host.check();
  const before = log.length;
  const status = await action('dry_run');
  assert.equal(status.ok, true);
  assert.equal(status.skipped, 'account_blocked');
  assert.deepEqual(status.targets, []);
  assert.equal(log.length, before);
});


test('conflicting BYOK, credit or pay-as-you-go metadata prevents the billable request even with a native label', async t => {
  const hints = [{ billingSource: 'external' }, { requestSource: 'pay_as_you_go' },
    { billingSource: 'subscription', personalApiKeyUsed: true },
    { billingSource: 'subscription', authMode: 'api_key' }, { billingSource: 'ai_credits' },
    { billingSource: 'subscription', credentialType: 'api_key' },
    { billingSource: 'subscription', endpoint: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', apiEndpoint: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', endpoint: 'https://cloudcode-pa.googleapis.com',
      apiServerUrl: 'https://generativelanguage.googleapis.com' },
    { billingSource: 'subscription', metadata: { credentialType: 'apikey' } },
    { chatModel: { billingSource: 'subscription', metadata: { endpoint: 'https://generativelanguage.googleapis.com' } } },
    { chatModel: { isOverage: true } }, { metadata: { authMode: 'gemini_developer_api' } }];
  for (const hint of hints) {
    const { host, save, log, user } = hostFixture(t);
    save(config);
    user.cascadeModelConfigData.clientModelConfigs = [{ ...lite, ...hint }];
    const outcome = await host.check();
    assert.ok(!log.some(([method]) => method === 'CreateConversation'));
    assert.equal(outcome.results[0].skipped, 'no_eligible_model_in_pool');
  }
});

test('a second identity field indicating a renamed or retagged chat is sufficient to preserve it', async () => {
  for (const edits of [{ title: 'In use' }, { tags: [] }, { metadata: { tags: ['work'] } }]) {
    const removed = [];
    const channel = api.createConversationChannel({ call: async method => {
      if (method === 'CreateConversation') return { id: 'synthetic' };
      if (method === 'GetConversation') return asConversation('synthetic', 1, edits);
      if (method === 'DeleteConversation') removed.push(method);
      return {};
    }, delay: async () => {} });
    await assert.rejects(channel.invokeTrigger({ modelId: lite.modelId }));
    assert.deepEqual(removed, []);
  }
});


test('the desktop watcher reuses only a current local sender on its own loopback origin', async () => {
  const localApi = require('../lib/local-api');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const start = src.indexOf('const quotaWindows = new Set();');
  const end = src.indexOf('\n}', src.indexOf('async function connectLocalQuotaWindow(', start));
  assert.ok(start > 0 && end > start);
  const origin = 'http://127.0.0.1:42204';
  const remoteOrigin = 'http://127.0.0.1:42205';
  const local = { getURL: () => origin + '/workspace' };
  const remote = { getURL: () => remoteOrigin, remote: true };
  const reads = [];
  const requireLocalApi = () => ({ ...localApi, connect: opts => {
    assert.equal(opts.allowDaemonFallback, false);
    return localApi.connect({ ...opts, authBootstrap: null, sessionFetch: async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, origin);
      if (endpoint.pathname === '/') return { status: 200, text: async () => '<html></html>' };
      reads.push(init.headers['x-codeium-csrf-token']);
      return { status: 200, text: async () => '{}' };
    } });
  } });
  const harness = require('node:vm').runInNewContext(src.slice(start, end + 2)
    + '\n({ quotaWindows, localQuotaWindows, connectLocalQuotaWindow })', {
    require: requireLocalApi, normalizeLoopbackOrigin: localApi.normalizeLoopbackOrigin,
    getWindowWebContents: w => w.sender, isRemoteSenderSession: wc => wc.remote,
    buildSenderOriginAuthOptions: ({ sender }, expected) => ({
      getCapturedCsrfToken: raw => sender === local && raw === expected ? 'fixture-local' : null
    }),
    createSenderCsrfResolver: () => undefined
  });
  harness.quotaWindows.add({ sender: remote });
  harness.quotaWindows.add({ sender: local });
  assert.deepEqual(Array.from(harness.localQuotaWindows(), item => item.origin), [origin]);
  await assert.rejects(harness.connectLocalQuotaWindow({ origin: remoteOrigin }));
  const client = await harness.connectLocalQuotaWindow({ origin });
  await client.callQuotaAutoStart('GetUserStatus', {});
  assert.deepEqual(reads, ['fixture-local']);
  local.isDestroyed = () => true;
  await assert.rejects(harness.connectLocalQuotaWindow({ origin }));
  assert.equal(harness.localQuotaWindows().length, 0);
});

test('a pending restart elsewhere in the account overview protects the still active old account', async t => {
  const email = 'probe@example.invalid';
  const next = 'next@example.invalid';
  const state = {
    accounts: [{ email, isActive: true, pendingManualRestart: false }, { email: next, isActive: false, pendingManualRestart: true }],
    switchInProgress: false, activeAccountEmail: email, pendingRestartTargetEmail: next, pendingManualRestart: true
  };
  const manager = { getOverviewState: () => state, isSwitchInFlight: () => false };
  t.mock.method(require('../lib/meter-accounts'), 'getSharedAccountsManager', () => manager);
  const { host, log, save } = hostFixture(t, { resolveActive: undefined });
  save(config);
  for (const manual of [true, false]) {
    state.pendingManualRestart = manual;
    await host.check();
    assert.deepEqual(log, []);
  }
});


test('the last read after identity work protects edited, untagged and active conversations on both cleanup paths', async () => {
  for (const orphan of [false, true]) {
    for (const mode of ['title', 'tags', 'running', 'withdrawn']) {
      let checked = false, revoked = false, deleted = 0;
      const original = asConversation('synthetic');
      const channel = api.createConversationChannel({
        canDelete: async () => { checked = true; return true; },
        stillAllowed: () => !revoked, delay: async () => {},
        call: async method => {
          if (method === 'CreateConversation') return original;
          if (method === 'ListConversations') return { conversations: [original] };
          if (method === 'DeleteConversation') { deleted++; return {}; }
          if (!checked) return original;
          if (mode === 'withdrawn') revoked = true;
          if (mode === 'tags') return { id: original.id, state: original.state };
          if (mode === 'title') return asConversation('synthetic', 1, { annotations: { title: 'My notes', tags: [tag] } });
          return mode === 'running' ? asConversation('synthetic', 2) : original;
        }
      });
      if (orphan) await channel.cleanupOrphans(['synthetic']);
      else await channel.invokeTrigger({ modelId: lite.modelId });
      assert.equal(deleted, 0, mode);
    }
  }
});

test('a known exhausted window vetoes activity in the same pool and invalid timers never authorize sending', async t => {
  const empty = { ...active, remainingFraction: 0 };
  for (const s of [snapshot(empty, full), snapshot(full, empty),
    snapshot({ ...full, hasResetTime: true }), snapshot({ ...full, resetAtMs: now + 10 })]) {
    assert.deepEqual(api.detectUnstartedQuotaTargets(s, config, now), []);
  }
  for (const exhausted of ['weekly', '5h']) {
    const { group, log, save, host } = hostFixture(t);
    save(config);
    group.buckets = ['weekly', '5h'].map(window => ({
      bucketId: 'gemini-' + window, window,
      ...(window === exhausted ? { remainingFraction: 0, resetTime: new Date(now + 40000).toISOString() }
        : { remainingFraction: 1 })
    }));
    await host.check();
    assert.ok(!log.some(([method]) => method === 'CreateConversation'), exhausted);
  }
});


test('opening history and clearing cooldown reflect another window’s current opt-in state', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/renderer/main.js'), 'utf8');
  const start = main.indexOf('const quotaProbePools = [');
  const end = main.indexOf('const VALID_AUTO_QUOTA_INTERVAL_MINS =', start);
  let current = config;
  const commands = require('node:vm').runInNewContext(
    'let userActionSeq=0;\n' + main.slice(start, end) + '\n({ changeQuotaAutoStart, read: () => [quotaAutoStart, userActionSeq] })', {
      syncHostSettingsUi() {}, window: {},
      callBackendWithPriority: async () => ({ result: { ok: true, config: current } })
    });
  const [initial, before] = commands.read();
  assert.equal(initial.weeklyEnabled, false);
  await commands.changeQuotaAutoStart('quotaAutoStartCheck', 'status');
  const [enabled, during] = commands.read();
  assert.equal(enabled.weeklyEnabled, true);
  assert.deepEqual(Array.from(enabled.enabledPools), config.enabledPools);
  assert.ok(during > before);
  current = {};
  await commands.changeQuotaAutoStart('quotaAutoStartCheck', 'clear_cooldown');
  assert.equal(commands.read()[0].weeklyEnabled, false);
  assert.ok(commands.read()[1] > during);
});


test('invalid or depleted sibling windows block a charge regardless of timer state or 5H consent', () => {
  const weeklyOnly = { ...config, fiveHourEnabled: false };
  for (const changes of [{ remainingFraction: 0 }, { remainingFraction: 0, hasResetTime: true, resetAtMs: now - 1 },
    { disabled: true }, { isExhausted: true }, { remainingFraction: NaN }, { noPermission: true },
    { unavailableForAccounting: true }, { hasResetTime: true, resetAtMs: null }]) {
    assert.deepEqual(api.detectUnstartedQuotaTargets(snapshot(full, { ...full, ...changes }), weeklyOnly, now), []);
  }
});

test('host retains vetoes for omitted, disabled, malformed, exhausted and duplicate summary windows before normalization', async t => {
  const future = new Date(now + 40000).toISOString();
  const past = new Date(now - 40000).toISOString();
  for (const [i, changes] of [
    { resetTime: future }, { remainingFraction: 0 }, { remainingFraction: 0, resetTime: past },
    { remainingFraction: 1, disabled: true }, { remainingFraction: 1, no_permission: true },
    { remainingFraction: .3, resetTime: 'invalid' }, { remainingFraction: -1 },
    { remainingFraction: .5 }, { remainingFraction: 0, resetTime: future }
  ].entries()) {
    const { group, log, save, host, action, replies } = hostFixture(t);
    save({ ...config, fiveHourEnabled: false });
    const sibling = { bucketId: 'gemini-5h', window: '5h', ...changes };
    if (i === 8) {
      replies.RetrieveUserQuotaSummary = () => ({ response: { groups: [group, { ...group, buckets: [sibling] }] } });
    } else {
      group.buckets.push(sibling);
      if (i === 7) group.buckets.push({ ...sibling, remainingFraction: 0 });
    }
    await host.check();
    assert.ok(!log.some(([method]) => method === 'CreateConversation'), 'case ' + i);
    assert.deepEqual((await action('dry_run')).targets, [], 'case ' + i);
  }
});

test('host preview distinguishes missing consent, empty selection and unavailable channel without RPCs', async t => {
  const { save, action, log } = hostFixture(t);
  for (const [settings, reason] of [
    [{}, 'weekly_disabled'], [{ ...config, enabledPools: [] }, 'no_pools_selected'],
    [{ ...config, channel: 'get_model_response' }, 'channel_unverified']
  ]) {
    save(settings);
    const status = await action('dry_run');
    assert.equal(status.skipped, reason);
    assert.deepEqual(status.targets, []);
    assert.equal(status.ok, true);
    assert.deepEqual(log, []);
  }
});

test('native loopback transport performs one request and never follows a redirect or retries a denied probe', async t => {
  const http = require('node:http');
  const paths = [];
  let status = 200;
  const server = http.createServer((req, res) => {
    req.resume();
    if (req.url === '/') return res.end('window.__APP_CONFIG__ = {"csrfToken":"fixture-only"};');
    paths.push(req.url);
    res.writeHead(status, { 'Content-Type': 'application/json', Location: '/not-allowed' });
    res.end(status === 200 ? '{"ok":true}' : 'fixture-only');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const client = await require('../lib/local-api').connectOrigin(origin, null, [origin]);
  assert.equal((await client.callQuotaAutoStart('GetUserStatus', {})).ok, true);
  for (status of [302, 403, 429]) {
    await assert.rejects(client.callQuotaAutoStart('CreateConversation', {}), error => !error.message.includes('fixture-only'));
  }
  assert.deepEqual(paths, ['/exa.language_server_pb.LanguageServerService/GetUserStatus',
    ...Array(3).fill('/product.v1.ConversationService/CreateConversation')]);
});


function probePreferences(handlers) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const start = source.indexOf('const quotaProbePools = [');
  const end = source.indexOf('const VALID_AUTO_QUOTA_INTERVAL_MINS =', start);
  return require('node:vm').runInNewContext('let userActionSeq=0;\n' + source.slice(start, end)
    + '\nquotaAutoStart = readQuotaStartOptions(initial);\n'
    + '({ change: changeQuotaAutoStart, read: () => quotaAutoStart, ui: () => quotaProbeUi })', {
    syncHostSettingsUi() {}, window: {}, initial: config, ...handlers
  });
}

test('slow read-only checks never prevent opt-out or revert a later pool deselection', async () => {
  for (const action of ['dry_run', 'status']) {
    let finish;
    let saved;
    let current = config;
    const wait = new Promise(resolve => { finish = resolve; });
    let first = true;
    const client = probePreferences({
      callBackendWithPriority: async () => {
        if (first) {
          first = false;
          return wait;
        }
        return { result: { ok: true, config: current } };
      },
      saveSettingsPayloadBridge: async ({ quotaAutoStartPatch: patch }) => {
        saved = patch;
        current = action === 'status' ? { ...config, enabledPools: [] } : {};
        return { ok: true, uiPreferences: { quotaAutoStart: current } };
      }
    });
    const pending = client.change('quotaAutoStartCheck', action);
    assert.ok(client.ui().busy);
    assert.ok(!client.ui().saving);
    if (action === 'status') await client.change('quotaAutoStartPool', main);
    else await client.change('quotaAutoStartWeekly', false);
    assert.equal(action === 'status' ? saved?.selected : saved?.weeklyEnabled, false);
    finish({ result: { ok: true, config, targets: [{ poolKey: main }] } });
    await pending;
    assert.equal(client.read().enabledPools.length, 0);
    assert.equal(client.read().weeklyEnabled, action === 'status');
    assert.ok(!client.ui().targets?.length);
  }
});

test('opening audit during a save queues one fresh status read after the write', async () => {
  const calls = [];
  let finish;
  const client = probePreferences({
    saveSettingsPayloadBridge: () => new Promise(resolve => { finish = resolve; }),
    callBackendWithPriority: async ({ liveBody }) => {
      calls.push(liveBody.action);
      return { result: { ok: true, config: {}, audit: [{ result: 'verified' }] } };
    }
  });
  const pending = client.change('quotaAutoStartWeekly', false);
  await client.change('quotaAutoStartCheck', 'status');
  await client.change('quotaAutoStartCheck', 'status');
  assert.deepEqual(calls, []);
  finish({ ok: true, uiPreferences: { quotaAutoStart: {} } });
  await pending;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['status']);
  assert.equal(client.ui().audit[0].result, 'verified');
});

test('an audit read preserves previews for matching settings, even when queued behind a dry run', async () => {
  for (const queued of [false, true]) {
    let current = config;
    const client = probePreferences({
      callBackendWithPriority: async ({ liveBody }) => ({ result: liveBody.action === 'dry_run'
        ? { ok: true, targets: [{ poolKey: main }], config: current }
        : { ok: true, audit: [{ result: 'verified' }], config: current } })
    });
    const check = client.change('quotaAutoStartCheck', 'dry_run');
    if (!queued) await check;
    await client.change('quotaAutoStartCheck', 'status');
    await check;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(client.ui().audit[0].result, 'verified');
    assert.equal(client.ui().targets?.[0].poolKey, main);
    current = {};
    await client.change('quotaAutoStartCheck', 'status');
    assert.equal(client.ui().targets, undefined);
    assert.equal(client.read().weeklyEnabled, false);
  }
});

test('a clear that finishes after opt-out refreshes the audit without restoring consent', async () => {
  let finish;
  let current = config;
  let cooldowns = [{ poolKey: main }];
  const client = probePreferences({
    callBackendWithPriority: async ({ liveBody }) => liveBody.action === 'clear_cooldown'
      ? new Promise(resolve => { finish = resolve; })
      : { result: { ok: true, config: current, cooldowns } },
    saveSettingsPayloadBridge: async () => {
      current = {};
      return { ok: true, uiPreferences: { quotaAutoStart: current } };
    }
  });
  await client.change('quotaAutoStartCheck', 'status');
  assert.equal(client.ui().cooldowns.length, 1);
  const clear = client.change('quotaAutoStartCheck', 'clear_cooldown');
  await client.change('quotaAutoStartWeekly', false);
  cooldowns = [];
  finish({ result: { ok: true, config } });
  await clear;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(client.read().weeklyEnabled, false);
  assert.equal(client.ui().cooldowns.length, 0);
});

test('read-only result messages distinguish skipped checks, stale previews, busy sessions and cooldowns', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const start = source.indexOf('function renderQuotaProbe(');
  const end = source.indexOf('function renderContextSettingsUI(', start);
  const render = require('node:vm').runInNewContext(source.slice(start, end) + '\nrenderQuotaProbe', {
    byId: (root, id) => root[id], nsT: key => key.split('.').pop()
  });
  const history = {};
  const result = {};
  const pool = { getAttribute: () => main, setAttribute() {}, classList: { toggle() {} } };
  const root = {
    'ag-ns-quota-probe': { querySelectorAll: key => key === '[data-quota-pool]' ? [pool] : [] },
    'ag-ns-probe-result': result, 'ag-ns-probe-audit': { open: true }, 'ag-ns-probe-history': history
  };
  const prefs = { quotaAutoStartWeekly: true, quotaAutoStartPools: [main] };
  for (const [skipped, text] of [['user_busy', 'activeSession'], ['in_flight', 'activeSession'],
    ['cooldown', 'inCooldown'], ['snapshot_unavailable', 'skipped']]) {
    render(root, prefs, { quotaProbe: { skipped } });
    assert.equal(result.textContent, text);
  }
  render(root, prefs, { quotaProbe: { busy: true, readingAudit: true, skipped: 'cooldown' } });
  assert.equal(result.textContent, 'inCooldown');
  assert.equal(history.textContent, 'busy');
  render(root, prefs, { quotaProbe: { busy: true, saving: false } });
  assert.ok(!pool.disabled);
  const stale = { targets: [{ poolKey: main, modelId: 'old' }], audit: [{ poolKey: 'unknown', result: 'verified' }] };
  render(root, {}, { quotaProbe: stale });
  assert.equal(result.textContent, 'disabled');
  assert.doesNotMatch(history.textContent, /Invalid Date|undefined|·\s*·/);
  assert.match(history.textContent, /verified/);
  render(root, { ...prefs, quotaAutoStartPools: [] }, { quotaProbe: stale });
  assert.equal(result.textContent, 'select');
});


test('the embedded live host reuses only a matching local origin and ignores a renderer-supplied origin', async t => {
  const { startEmbeddedLiveHost } = require('../lib/live-host');
  const primary = 'http://127.0.0.1:41231';
  const otherOrigin = 'http://127.0.0.1:41232';
  const thirdOrigin = 'http://127.0.0.1:41233';
  const seen = [];
  let hooks, stopped = false;
  t.mock.method(collector, 'startQuotaAutoStartHost', opts => {
    hooks = opts;
    return { dispose() { stopped = true; } };
  });
  t.mock.method(collector, 'quotaAutoStartAction', async (_, { origin }) => {
    seen.push(origin);
    return { ok: true, targets: [] };
  });
  const api = { origin: primary, callQuotaAutoStart: () => { throw Error('read only'); } };
  const bridge = await startEmbeddedLiveHost({ api, initialOrigins: [primary, otherOrigin] });
  t.after(() => bridge.stop());
  const self = 'http://127.0.0.1:' + bridge.port;
  bridge.registerOrigin(self);
  bridge.registerOrigin(thirdOrigin);
  assert.deepEqual(hooks.getOrigins(), [primary, otherOrigin, thirdOrigin]);
  assert.ok(await hooks.connect({ origin: primary }) === api);
  const response = await fetch(self + '/quota-autostart-action', {
    method: 'POST', headers: { Origin: self, 'X-AG-Context-Token': bridge.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'dry_run', origin: otherOrigin })
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  assert.deepEqual(seen, [null]);
  await bridge.stop();
  assert.ok(stopped);
});

test('live quota connections exclude remote bridges and bind a secondary origin to its own daemon', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  const start = src.indexOf('function liveQuotaProbeOptions(');
  const end = src.indexOf('\n}', start);
  assert.ok(start > 0 && end > start);
  const primary = 'http://127.0.0.1:41261';
  const secondary = 'http://127.0.0.1:41262';
  const remote = 'http://127.0.0.1:41263';
  const self = 'http://127.0.0.1:41264';
  const localApi = require('../lib/local-api');
  const daemonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-live-'));
  for (const [port, token] of [[41261, 'fixture-primary'], [41262, 'fixture-only']]) {
    fs.writeFileSync(path.join(daemonDir, 'hub_' + port + '.json'), JSON.stringify({
      httpPort: port, csrfToken: token, pid: process.pid
    }));
  }
  const options = require('node:vm').runInNewContext(src.slice(start, end + 2) + '\nliveQuotaProbeOptions', {
    normalizeLoopbackOrigin: localApi.normalizeLoopbackOrigin,
    resolveDaemonHubForOrigin: value => localApi.resolveDaemonHubForOrigin(value, { daemonDir, isPidAlive: pid => pid === process.pid }),
    connect: async opts => {
      assert.equal(opts.origin, secondary);
      assert.equal(opts.allowDaemonFallback, false);
      assert.equal(await opts.resolveCsrfToken(secondary), 'fixture-only');
      assert.ok(!await opts.resolveCsrfToken(primary));
      assert.ok(!await opts.resolveCsrfToken(remote));
      return { origin: opts.origin };
    }
  });
  const hooks = options(() => ({ origin: primary }), () => [primary, secondary, remote, self],
    { isRemoteOrigin: o => o === remote }, () => self, 'callQuotaAutoStart');
  assert.deepEqual(Array.from(hooks.getOrigins()), [primary, secondary]);
  for (const origin of [remote, self, 'https://example.invalid']) await assert.rejects(hooks.connect({ origin }));
  assert.equal((await hooks.connect({ origin: secondary })).origin, secondary);
});

test('a local account or origin change during the last read prevents direct and pending deletes', async t => {
  for (const pending of [false, true]) {
    for (const change of ['account', 'switch', 'origin']) {
      let here = true;
      const { save, replies, session, log, host, action } = hostFixture(t, {
        getOrigins: () => here ? ['http://127.0.0.1:42282'] : []
      });
      save(config);
      if (pending) {
        replies.DeleteConversation = () => { throw Error('offline'); };
        await host.check();
        log.length = 0;
        replies.ListConversations = () => ({ conversations: [asConversation('test-only')] });
        replies.DeleteConversation = () => ({});
      }
      let reads = 0;
      replies.GetConversation = () => {
        if (++reads === (pending ? 1 : 2)) {
          if (change === 'account') session.email = 'new@example.invalid';
          if (change === 'switch') session.switchInProgress = true;
          if (change === 'origin') here = false;
        }
        return asConversation('test-only', 1);
      };
      await host.check();
      assert.equal(reads, pending ? 1 : 2);
      assert.equal(log.some(([method]) => method === 'DeleteConversation'), false, change);
      assert.equal((await action('status')).pendingCleanup, 1);
    }
  }
});

test('explicit exhaustion, invalid dates and contradictory fields never authorize a paid request', async t => {
  const past = new Date(now - 40000).toISOString();
  for (const changes of [
    { isExhausted: true }, { is_exhausted: true }, { hasResetTime: true }, { has_reset_time: true },
    { resetTime: '0' }, { resetTime: '2026-02-31T12:30:00Z' }, { resetTime: 0 },
    { resetTime: past, resetAtMs: now + 40000 }, { resetTime: past, reset_time: new Date(now + 40000).toISOString() },
    { remaining_fraction: 0 }, { fraction: .1 }
  ]) {
    const { bucket, save, action, host, log } = hostFixture(t);
    Object.assign(bucket, changes);
    save(config);
    assert.deepEqual((await action('dry_run')).targets, [], JSON.stringify(changes));
    await host.check();
    assert.ok(!log.some(([method]) => method === 'CreateConversation'));
  }
  const { bucket, save, action } = hostFixture(t);
  Object.assign(bucket, { resetTime: past, resetAtMs: now - 40000 });
  save(config);
  assert.equal((await action('dry_run')).targets.length, 1);
});

test('live model metadata in either naming convention vetoes non-subscription charges', () => {
  for (const hint of [
    { is_payg: true }, { is_overage: true }, { personal_api_key_used: true },
    { using_personal_api_key: true }, { is_personal_api_key: true }, { quota_model: 'payg_usage' },
    { request_source: 'external' }, { auth_source: 'personal_api_key' },
    { modelInfo: { billingSource: 'credits' } }, { quotaInfo: { isPayg: true } },
    { model_info: { auth_source: 'byok' } }, { quota_info: { credential_type: 'apikey' } }
  ]) {
    const selected = api.selectMinimalModelForPool([{ ...lite, billingSource: 'subscription', ...hint }], main);
    assert.equal(selected, null, JSON.stringify(hint));
  }
});

test('suspended status in a verified observation prevents any further service call', async t => {
  for (const nested of [false, true]) {
    const { host, save, log, user, group, opts } = hostFixture(t);
    save(config);
    const blocked = { ...user, suspended: true };
    const data = { fetchedAtMs: now, userStatusRes: nested ? { userStatus: blocked } : blocked,
      quotaSummaryRes: { groups: [group] }, accountScopeKey: collector.buildAccountScopeKey(user.email) };
    assert.equal((await host.observe(opts.origin, data)).skipped, 'account_blocked');
    assert.equal((await host.check()).skipped, 'account_blocked');
    assert.equal(log.length, 0);
  }
});

test('partial lists never relinquish ownership and a missing probe requires fresh account confirmation', async () => {
  const partial = { id: 'partial', runState: 1 };
  const released = [];
  let valid = true;
  const channel = api.createConversationChannel({
    canDelete: async () => valid,
    call: async method => {
      assert.equal(method, 'ListConversations');
      return { conversations: [partial] };
    }
  });
  await channel.cleanupOrphans(['partial'], null, id => released.push(id));
  valid = false;
  await channel.cleanupOrphans(['missing'], null, id => released.push(id));
  assert.deepEqual(released, []);
  valid = true;
  await channel.cleanupOrphans(['missing'], null, id => released.push(id));
  assert.deepEqual(released, ['missing']);
});

test('a protobuf page with no repeated items can still lead to a busy conversation', async () => {
  const busy = asConversation('working', 'RUN_STATE_RUNNING');
  const channel = api.createConversationChannel({
    call: async (_, payload) => payload.pageToken ? { conversations: [busy] } : { nextPageToken: 'second' }
  });
  assert.deepEqual(await channel.listRunningConversations(), [busy]);
  const list = data => api.createConversationChannel({ call: async () => data }).listRunningConversations();
  assert.deepEqual(await list({ totalSize: 0 }), []);
  for (const bad of [{ totalSize: 4 }, { conversations: null }, { wrong: [] }, { nextPageToken: false }]) {
    await assert.rejects(list(bad));
  }
});

test('a first save under a missing state directory creates it under the shared settings lock', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quota-new-')), 'nested', 'state');
  const opts = { stateDir: dir, agDir: dir };
  assert.ok(!fs.existsSync(dir));
  assert.ok(collector.savePluginSettings({ quotaAutoStart: config }, opts).ok);
  assert.deepEqual(collector.getPluginSettings(opts).quotaAutoStart.enabledPools, config.enabledPools);
});

test('an empty or mismatched probe poll preserves ownership until a later verified cleanup', async t => {
  for (const payload of [{}, asConversation('other-chat', 1, { title: 'Other chat' })]) {
    const { save, replies, log, host, action } = hostFixture(t);
    save(config);
    replies.GetConversation = () => payload;
    await host.check();
    assert.deepEqual(log.filter(([m]) => m === 'DeleteConversation'), []);
    assert.equal((await action('status')).pendingCleanup, 1);
    replies.ListConversations = () => ({ conversations: [asConversation('test-only')] });
    replies.GetConversation = () => asConversation('test-only');
    await host.check();
    assert.deepEqual(log.filter(([m]) => m === 'DeleteConversation').map(([, p]) => p.conversationId), ['test-only']);
    assert.equal((await action('status')).pendingCleanup, 0);
    assert.equal(log.filter(([m]) => m === 'CreateConversation').length, 1);
  }
});

test('a disabled or exhausted empty mirror vetoes the same pool regardless of ordering', async t => {
  for (const flag of ['disabled', 'noPermission', 'no_permission', 'isExhausted', 'is_exhausted']) {
    for (const reverse of [true, false]) {
      const { save, replies, group, log, host, action } = hostFixture(t);
      save(config);
      const mirror = { ...group, [flag]: true, buckets: [] };
      replies.RetrieveUserQuotaSummary = () => ({ groups: reverse ? [mirror, group] : [group, mirror] });
      assert.deepEqual((await action('dry_run')).targets, [], flag);
      await host.check();
      assert.ok(!log.some(([m]) => m === 'CreateConversation'), flag);
    }
  }
  const { save, replies, group, action } = hostFixture(t);
  save(config);
  replies.RetrieveUserQuotaSummary = () => ({ groups: [group, {
    groupId: 'claude', displayName: 'Claude & GPT', disabled: true, buckets: []
  }] });
  assert.equal((await action('dry_run')).targets.length, 1);
});

test('a Carbon mirror without buckets can veto a valid dedicated quota group in either order', async t => {
  const { save, replies, user, group, log, host, action } = hostFixture(t);
  user.cascadeModelConfigData.clientModelConfigs = [{ modelId: 'gemini-4-carbon-low' }];
  Object.assign(group, { groupId: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon' });
  save({ ...config, enabledPools: [carbon] });
  assert.equal((await action('dry_run')).targets[0]?.modelId, 'gemini-4-carbon-low');
  for (const props of [{ disabled: true }, { isExhausted: true, buckets: [] }]) {
    const mirror = { groupId: group.groupId, displayName: group.displayName, ...props };
    for (const groups of [[mirror, group], [group, mirror]]) {
      replies.RetrieveUserQuotaSummary = () => ({ groups });
      assert.deepEqual((await action('dry_run')).targets, []);
      await host.check();
      assert.ok(!log.some(([m]) => m === 'CreateConversation'));
    }
  }
});

test('a block on either status envelope stops scheduling and passive quota observations', async t => {
  for (const observed of [false, true]) {
    for (const flags of [{ validation_required: true }, { user_status: { auth_invalid: true } }, { status: 403 }]) {
      const { save, replies, log, host, opts, group, user } = hostFixture(t);
      save(config);
      const userStatusRes = { userStatus: user, ...flags };
      replies.GetUserStatus = () => userStatusRes;
      if (observed) await host.observe(opts.origin, {
        accountScopeKey: collector.buildAccountScopeKey(user.email), userStatusRes,
        quotaSummaryRes: { groups: [group] }, fetchedAtMs: now
      });
      else await host.check();
      replies.GetUserStatus = () => ({ userStatus: user });
      assert.equal((await host.check()).skipped, 'account_blocked');
      assert.deepEqual(log.map(([m]) => m), observed ? [] : ['GetUserStatus']);
    }
  }
});

test('mixed status envelopes cannot authorize an automatic call or removal, even with an active primary user', async t => {
  const { save, replies, log, host, opts, group, user, action } = hostFixture(t);
  save(config);
  const userStatusRes = { userStatus: user, user_status: { ...user, email: 'other@example.invalid' } };
  replies.GetUserStatus = () => userStatusRes;
  assert.equal((await action('dry_run')).skipped, 'preflight_failed');
  assert.equal((await host.check()).skipped, 'preflight_failed');
  assert.equal((await host.observe(opts.origin, {
    accountScopeKey: collector.buildAccountScopeKey(user.email), userStatusRes,
    quotaSummaryRes: { groups: [group] }, fetchedAtMs: now
  })).skipped, 'preflight_failed');
  assert.deepEqual(log.map(([method]) => method), ['GetUserStatus', 'GetUserStatus']);
});

test('a settings change during lock acquisition or reservation write cancels dispatch without using an attempt', async t => {
  for (const action of ['openSync', 'renameSync']) {
    let allowed = true;
    const run = controllerFixture({ loadConfig: () => allowed ? config : {} });
    const original = fs[action];
    const hook = t.mock.method(fs, action, function (...args) {
      const result = original.apply(this, args);
      const name = String(args[action === 'renameSync' ? 1 : 0]);
      if (name.includes('quota_autostart_state_v1.json') && (action === 'renameSync' || args[1] === 'wx')) allowed = false;
      return result;
    });
    const response = await run.evaluate();
    hook.mock.restore();
    assert.equal(allowed, false);
    assert.deepEqual(run.log.send, []);
    assert.equal(response.results[0].skipped, 'context_changed');
    assert.deepEqual(run.ctrl.getStatus().audit, []);
    assert.deepEqual(run.ctrl.getStatus().cooldowns, []);
    allowed = true;
    assert.equal((await run.evaluate()).results[0].verified, true);
  }
});

test('conversation totals must account for every distinct id before sending or releasing ownership', async () => {
  const idle = asConversation('idle');
  const partial = { conversations: [idle] };
  for (const pages of [
    [{ conversations: [], totalSize: 4 }], [{ ...partial, total_size: '4' }],
    [{ ...partial, totalSize: 2, nextPageToken: 'more' }, partial],
    [{ ...partial, totalSize: 2, nextPageToken: 'more' }, { conversations: [] }],
    [{ ...partial, totalSize: 1, total_size: 2 }], [{ ...partial, totalSize: false }],
    [{ ...partial, totalSize: '1.5' }], [{ ...partial, totalSize: -1 }],
    [{ ...partial, totalSize: 3, nextPageToken: 'more' }, { conversations: [asConversation('busy', 2)], totalSize: 2 }]
  ]) {
    const channel = api.createConversationChannel({ call: async (_, body) => pages[body.pageToken ? 1 : 0] });
    const run = controllerFixture({ listRunningConversations: channel.listRunningConversations });
    assert.equal((await run.evaluate()).skipped, 'preflight_failed');
    assert.deepEqual(run.log.send, []);
    const released = [];
    await assert.rejects(channel.cleanupOrphans(['ours'], null, id => released.push(id)), /invalid_list|incomplete_list/);
    assert.deepEqual(released, []);
  }
  const busy = asConversation('busy', 2);
  const ok = api.createConversationChannel({ call: async (_, body) => body.pageToken
    ? { conversations: [busy] } : { ...partial, total_size: '2', nextPageToken: 'more' } });
  assert.deepEqual(await ok.listRunningConversations(), [busy]);
});

test('settings search leads to the pool selector and read-only checks in the current language', () => {
  const ui = require('../src/renderer/context-settings-ui');
  const words = { 'ns.qProbe.pools': '要监听的额度池', 'ns.qProbe.preview': '预检一次',
    'ns.qProbe.clear': '清除当前账号冷却', 'ns.qProbe.audit': '最近 30 条记录与冷却' };
  const entries = ui.buildPluginSettingsSearchIndex({ lang: 'zh-CN', t: key => words[key] || key });
  for (const term of ['额度池', '预检', '清除', '记录', 'dry run']) {
    const hit = ui.matchPluginSettingsSearch(entries, term).find(row => row.targetId === 'ag-ns-quota-probe');
    assert.equal(hit?.subpage, 'accounts', term);
  }
});

test('both quota response layers stop scheduled and observed probes, preserving the exact account block', async t => {
  for (const observed of [true, false]) {
    for (const nested of [false, true]) {
      for (const [signal, reason] of [[{ status: 429 }, 'http_429'], [{ statusCode: 401 }, 'http_401'],
        [{ validation_required: true }, 'account_blocked'], [{ suspended: true }, 'account_blocked']]) {
        const { save, replies, log, host, opts, group, user, action } = hostFixture(t);
        const quotaSummaryRes = nested ? { response: { groups: [group], ...signal } }
          : { ...(signal.status ? {} : { groups: [group] }), ...signal };
        replies.RetrieveUserQuotaSummary = () => quotaSummaryRes;
        save(config);
        const output = observed ? await host.observe(opts.origin, {
          accountScopeKey: collector.buildAccountScopeKey(user.email), userStatusRes: { userStatus: user },
          quotaSummaryRes, fetchedAtMs: now
        }) : await host.check();
        assert.equal(output.skipped, reason);
        const blocked = (await action('status')).cooldowns[0];
        assert.equal(blocked?.reason, reason);
        assert.equal(blocked.untilMs, now + 6 * 60 * minute);
        assert.equal((await host.check()).skipped, 'account_blocked');
        assert.deepEqual(log.map(([m]) => m), observed ? [] : ['GetUserStatus', 'RetrieveUserQuotaSummary']);
      }
    }
  }
});

test('status preserves HTTP reasons and a valid snake-case user can preview alongside an omitted empty group', async t => {
  const { save, replies, log, group, user, action } = hostFixture(t);
  save(config);
  replies.GetUserStatus = () => ({ user_status: user });
  replies.RetrieveUserQuotaSummary = () => ({ groups: [group, { groupId: 'other', disabled: true }] });
  assert.equal((await action('dry_run')).targets[0]?.modelId, lite.modelId);
  const snake = { email: user.email, cascade_model_config_data: { client_model_configs: [lite, flash] } };
  replies.GetUserStatus = () => ({ user_status: snake });
  assert.equal((await action('dry_run')).targets[0]?.modelId, lite.modelId);
  for (const invalid of [
    { ...snake, cascadeModelConfigData: user.cascadeModelConfigData },
    { ...snake, cascade_model_config_data: { client_model_configs: null } },
    { ...snake, cascade_model_config_data: { client_model_configs: [lite], clientModelConfigs: [] } }
  ]) {
    replies.GetUserStatus = () => ({ user_status: invalid });
    assert.equal((await action('dry_run')).skipped, 'preflight_failed');
  }
  replies.GetUserStatus = () => ({ status: 403 });
  assert.equal((await action('dry_run')).skipped, 'http_403');
  assert.equal((await action('status')).cooldowns[0]?.reason, 'http_403');
  assert.equal(log.some(([m]) => m === 'CreateConversation'), false);
});

test('quota reads for a separate state directory cannot notify another profile watcher', async t => {
  const { host, opts, user, group } = hostFixture(t);
  const observed = [];
  host.observe = (...args) => observed.push(args);
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'other-profile-'));
  const connect = async () => ({ origin: opts.origin,
    call: async method => method === 'GetUserStatus' ? { userStatus: user } : { groups: [group] } });
  const result = await collector.fetchQuotaSnapshotFromHost({ origin: opts.origin, connect,
    stateDir, forceRefresh: true, nowFn: () => now });
  assert.equal(result.ok, true);
  assert.equal(observed.length, 0);
});

test('an audit refresh cannot hide a failed opt-out, whether opened before or during the write', async () => {
  for (const auditFirst of [false, true]) {
    let failSave, resolveRead, reads = 0, ok = false;
    const saved = new Promise(resolve => { failSave = resolve; });
    const client = probePreferences({
      saveSettingsPayloadBridge: () => ok ? { ok: true, uiPreferences: { quotaAutoStart: {} } } : saved,
      callBackendWithPriority: () => {
        if (++reads === 1 && auditFirst) return new Promise(resolve => { resolveRead = resolve; });
        return { result: { ok: true, config, audit: [{ result: 'not_started' }] } };
      }
    });
    const read = () => client.change('quotaAutoStartCheck', 'status');
    const pending = auditFirst && read();
    const write = client.change('quotaAutoStartWeekly', false);
    if (!auditFirst) await read();
    failSave({ ok: false });
    await write;
    resolveRead?.({ result: { ok: true, config } });
    if (pending) await pending;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(client.read().weeklyEnabled, true);
    assert.equal(client.ui().error, true);
    assert.equal(client.ui().audit[0].result, 'not_started');
    ok = true;
    await client.change('quotaAutoStartWeekly', false);
    assert.ok(!client.ui().error);
    assert.equal(client.read().weeklyEnabled, false);
  }
});

const core = require('../lib/meter-core');
const dailyCompare = require('../src/renderer/daily-usage-compare');

test('probe conversation IDs persist past deletion for accounting isolation, release only on user adoption, and fail closed when malformed', async () => {
  const c = controllerFixture({
    invokeTrigger: async ({ onCreated, onDeleted }) => {
      onCreated('probe-del-1');
      onDeleted('probe-del-1');
      return { ok: true };
    }
  });
  const res = await c.evaluate();
  assert.equal(res.results[0].verified, true);
  assert.equal(c.ctrl.getStatus().pendingCleanup, 0);
  assert.equal(api.readKnownProbeConversationIds(c.stateDir).has('probe-del-1'), true);

  // User renaming/adopting a probe conversation releases both orphan ownership and probe isolation.
  let adoptReleaseReason = '';
  const channel = api.createConversationChannel({
    call: async (method) => {
      if (method === 'CreateConversation') return { conversation: asConversation('probe-adopted-1', 2) };
      if (method === 'GetConversation') return asConversation('probe-adopted-1', 1, { annotations: { title: 'My Real Task', tags: [tag] } });
      throw Error('unexpected_' + method);
    },
    nowFn: () => now,
    delay: async () => {}
  });
  await assert.rejects(channel.invokeTrigger({
    modelId: lite.modelId,
    onRelease: (_id, reason) => { adoptReleaseReason = reason; }
  }), /probe_ownership_changed/);
  assert.equal(adoptReleaseReason, 'ownership_changed');

  const adopted = controllerFixture({
    invokeTrigger: async ({ onCreated, onRelease }) => {
      onCreated('probe-adopted-2');
      onRelease('probe-adopted-2', 'ownership_changed');
      throw Error('probe_ownership_changed');
    }
  });
  await adopted.evaluate();
  assert.equal(adopted.ctrl.getStatus().pendingCleanup, 0);
  assert.equal(api.readKnownProbeConversationIds(adopted.stateDir).has('probe-adopted-2'), false);

  // Missing conversations released during orphan cleanup stay in probeIds for accounting isolation.
  const orphanRun = controllerFixture({
    invokeTrigger: async ({ onCreated }) => { onCreated('probe-missing-1'); throw Error('lost'); }
  });
  await orphanRun.evaluate();
  assert.equal(api.readKnownProbeConversationIds(orphanRun.stateDir).has('probe-missing-1'), true);
  const cleanupCh = api.createConversationChannel({
    call: async (method) => {
      if (method === 'ListConversations') return { conversations: [] };
      throw Error('unexpected_' + method);
    }
  });
  await orphanRun.ctrl.cleanupOrphanProbeConversations(account, cleanupCh.cleanupOrphans);
  assert.equal(orphanRun.ctrl.getStatus().pendingCleanup, 0);
  assert.equal(api.readKnownProbeConversationIds(orphanRun.stateDir).has('probe-missing-1'), true);

  // Legacy v1 state without probeIds remains valid; malformed probeIds fails closed.
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-legacy-state-'));
  fs.writeFileSync(path.join(legacyDir, api.QUOTA_AUTOSTART_STATE_FILE), JSON.stringify({
    schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: []
  }));
  const legacyCtrl = api.createQuotaAutoStartController({ ...c.deps, stateDir: legacyDir });
  assert.equal(legacyCtrl.getStatus().ok, true);

  for (const badProbeIds of [
    'not-an-array',
    [{ id: 'bad@email.com', atMs: now }],
    [{ id: 'valid-1', atMs: 'nan' }],
    [{ id: 'valid-1', atMs: now, extra: 1 }],
    Array.from({ length: 201 }, (_, i) => ({ id: 'probe-' + i, atMs: now + i }))
  ]) {
    const badDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-bad-probes-'));
    fs.writeFileSync(path.join(badDir, api.QUOTA_AUTOSTART_STATE_FILE), JSON.stringify({
      schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [], probeIds: badProbeIds
    }));
    const badCtrl = api.createQuotaAutoStartController({ ...c.deps, stateDir: badDir });
    assert.equal(badCtrl.getStatus().ok, false);
  }
});

test('probe calls are excluded from recordModelCalls, dailyMap, recentRequestLogs, usageBilling, quota ratios, and dailyCompare without false positives on real "?" chats', async () => {
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-probe-guard-'));
  const agCliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-probe-guard-cli-'));
  const deletedProbeCid = '11111111-2222-3333-4444-555555555555';
  const transcriptProbeCid = '22222222-3333-4444-5555-666666666666';
  const realQuestionCid = '33333333-4444-5555-6666-777777777777';
  const adoptedCid = '44444444-5555-6666-7777-888888888888';

  // Record a deleted probe ID in quota_autostart_state_v1.json (orphans empty, probeIds populated).
  fs.writeFileSync(path.join(agDir, api.QUOTA_AUTOSTART_STATE_FILE), JSON.stringify({
    schemaVersion: 1,
    windows: {},
    blocks: {},
    orphans: [],
    audit: [],
    probeIds: [{ id: deletedProbeCid, atMs: now }]
  }));

  // 1. recordModelCalls rejects probe calls (by known probeId, title, tag, or flag) while keeping real calls.
  const recRes = collector.recordModelCalls([
    {
      callId: 'resp_probe_known_id',
      cascadeId: deletedProbeCid,
      model: 'gemini-3.8-flash-lite',
      inputTokens: 1200,
      outputTokens: 15,
      totalTokens: 1215,
      date: '2026-12-19',
      created_at: '2026-12-19T08:00:00.000Z',
      timestamp: Date.parse('2026-12-19T08:00:00.000Z'),
      accountScopeKey: account,
      accountAttributionConfidence: 'session_window_verified',
      status: 'final'
    },
    {
      callId: 'resp_probe_tagged',
      cascadeId: '55555555-6666-7777-8888-999999999999',
      tags: [tag],
      sessionTitle: title,
      model: 'gemini-3.8-flash-lite',
      inputTokens: 900,
      outputTokens: 10,
      totalTokens: 910,
      date: '2026-12-19',
      created_at: '2026-12-19T08:05:00.000Z',
      timestamp: Date.parse('2026-12-19T08:05:00.000Z'),
      accountScopeKey: account,
      accountAttributionConfidence: 'session_window_verified',
      status: 'final'
    },
    {
      callId: 'resp_real_user_1',
      cascadeId: realQuestionCid,
      model: 'gemini-3.8-flash',
      inputTokens: 10000,
      cacheReadTokens: 20000,
      outputTokens: 1500,
      totalTokens: 31500,
      date: '2026-12-18',
      created_at: '2026-12-18T10:00:00.000Z',
      timestamp: Date.parse('2026-12-18T10:00:00.000Z'),
      accountScopeKey: account,
      accountAttributionConfidence: 'session_window_verified',
      status: 'final'
    }
  ], { agDir, stateDir: agDir, disableSqlite: true });
  assert.equal(recRes.ok, true);
  assert.equal(recRes.changed, true);

  const ledgerRaw = JSON.parse(fs.readFileSync(path.join(agDir, 'pricing_ledger_v1.json'), 'utf8'));
  assert.ok(ledgerRaw.calls.resp_real_user_1, 'real user call must be persisted');
  assert.equal(ledgerRaw.calls.resp_probe_known_id, undefined, 'known probe cascadeId must not enter ledger');
  assert.equal(ledgerRaw.calls.resp_probe_tagged, undefined, 'tagged probe call must not enter ledger');

  // 2. Even if a legacy probe call already sits in pricing_ledger_v1.json on an otherwise zero-usage day (2026-12-19),
  // AND a probe transcript/pb sits on disk on 2026-12-19, collectTokenHistory must never create a fake active day.
  ledgerRaw.calls.resp_legacy_probe = {
    callId: 'resp_legacy_probe',
    cascadeId: deletedProbeCid,
    model: 'gemini-3.8-flash-lite',
    inputTokens: 4500,
    outputTokens: 20,
    totalTokens: 4520,
    date: '2026-12-19',
    created_at: '2026-12-19T08:01:00.000Z',
    timestamp: Date.parse('2026-12-19T08:01:00.000Z'),
    accountScopeKey: account,
    accountAttributionConfidence: 'session_window_verified',
    status: 'final'
  };
  fs.writeFileSync(path.join(agDir, 'pricing_ledger_v1.json'), JSON.stringify(ledgerRaw));

  fs.mkdirSync(path.join(agDir, 'conversations'), { recursive: true });
  fs.writeFileSync(path.join(agDir, 'conversations', deletedProbeCid + '.pb'), 'probe');
  fs.writeFileSync(path.join(agDir, 'conversations', transcriptProbeCid + '.pb'), 'probe');
  fs.writeFileSync(path.join(agDir, 'conversations', realQuestionCid + '.pb'), 'real');
  fs.writeFileSync(path.join(agDir, 'conversations', adoptedCid + '.pb'), 'adopted');

  const writeTranscript = (cid, lines) => {
    const dir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'transcript.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  };
  // Probe transcript on zero-usage day 2026-12-19 (identified only by title/tag).
  writeTranscript(transcriptProbeCid, [
    { type: 'USER_INPUT', role: 'user', content: '?', title, tags: [tag], created_at: '2026-12-19T09:00:00.000Z' },
    { id: 'resp_probe_tx', cascadeId: transcriptProbeCid, title, tags: [tag], model: 'gemini-3.8-flash-lite', input_tokens: 3000, output_tokens: 12, created_at: '2026-12-19T09:00:02.000Z' }
  ]);
  // Real user conversation where the user actually typed "?" on 2026-12-18 (no probe title/tag/id).
  writeTranscript(realQuestionCid, [
    { type: 'USER_INPUT', role: 'user', content: '?', created_at: '2026-12-18T10:00:00.000Z' },
    { id: 'resp_real_user_1', cascadeId: realQuestionCid, model: 'gemini-3.8-flash', input_tokens: 10000, cache_read_tokens: 20000, output_tokens: 1500, created_at: '2026-12-18T10:00:05.000Z' }
  ]);
  // User-adopted conversation (removed from probeIds, later renamed to a normal title while retaining the probe tag) on 2026-12-17.
  writeTranscript(adoptedCid, [
    { type: 'USER_INPUT', role: 'user', content: '?', metadata: { title, tags: [tag] }, created_at: '2026-12-17T11:00:00.000Z' },
    { id: 'resp_adopted_user', cascadeId: adoptedCid, metadata: { title: 'Debugging parser', tags: [tag] }, tags: [tag], model: 'gemini-3.8-flash', input_tokens: 5000, output_tokens: 500, created_at: '2026-12-17T11:05:00.000Z' }
  ]);

  const history = await collector.collectTokenHistoryAsync({
    agDir, agCliDir, stateDir: agDir, disableSqlite: true, force: true, skipHostFetch: true,
    trajectorySummaries: {
      [adoptedCid]: { summary: 'Debugging parser', tags: [tag] }
    },
    livePlanStatus: { status: 'identified', tierKey: 'pro', tierName: 'Pro', email: 'user@example.invalid', cascadeModelConfigs: [] }
  });

  assert.equal(history.dailyMap['2026-12-19'], undefined, 'probe-only day must NOT become an active day in dailyMap');
  assert.equal(history.dailyMap['2026-12-18']?.total, 31500, 'real "?" user chat must remain intact');
  assert.equal(history.dailyMap['2026-12-17']?.total, 5500, 'user-adopted renamed conversation must remain counted');
  assert.equal(history.summary.activeDaysCount, 2);
  assert.equal(history.sources.desktop.conversationsCount, 2);
  assert.equal(history.sources.desktop.transcriptsCount, 2);
  assert.equal(history.recentRequestLogs.some(r => r.cascadeId === deletedProbeCid || r.cascadeId === transcriptProbeCid), false);
  assert.equal(Object.values(history.usageBilling.titles || {}).includes(title), false);
  assert.equal(history.usageBilling.titles[adoptedCid], 'Debugging parser');
  assert.equal(history.usageBilling.calls.some(row => {
    const sess = history.usageBilling.labels[row[2]];
    return sess === deletedProbeCid || sess === transcriptProbeCid;
  }), false);
  assert.equal(history.usageByAccount[account]?.dailyMap?.['2026-12-19'], undefined);

  // 3. Quota window usage & quota-to-token ratio ignore probe calls.
  const probeOnlyWin = collector.summarizeAccountWindowUsage({
    agDir, accountScopeKey: account, poolKey: main,
    startMs: Date.parse('2026-12-19T00:00:00.000Z'),
    endMs: Date.parse('2026-12-19T23:59:59.000Z'),
    disableSqlite: true
  });
  assert.equal(probeOnlyWin.requestCount, 0);
  assert.equal(probeOnlyWin.totalTokens, 0);

  const capacity = core.estimateQuotaCapacityFromLedgerSamples({
    accountScopeKey: account, poolKey: main, windowKey: 'weekly', remainingFraction: 0.98,
    quotaIntervals: [{
      accountScopeKey: account, poolKey: main, windowKey: 'weekly',
      deltaPp: -2, totalTokens: probeOnlyWin.totalTokens, isReliableContinuous: true
    }]
  });
  assert.equal(capacity.estTotalTokens, null, 'probe-only 0-token window must never fabricate a quota capacity slope');

  // 4. Task quota & daily usage compare exclude probes and avoid 0 tokens/pp efficiency distortion.
  const tqReject = collector.mergeRendererTaskQuotaObservation({
    sessionId: deletedProbeCid,
    observation: { taskId: deletedProbeCid + '::user_0', sessionId: deletedProbeCid, windows: { weekly: { status: 'observed', realDeltaPp: 1 } } }
  }, { stateDir: agDir });
  assert.equal(tqReject.merged, false);
  assert.equal(tqReject.reason, 'quota_autostart_probe');

  const cmpState = dailyCompare.createEmptyState();
  const dayStart = new Date(2026, 11, 19, 8, 0).getTime();
  dailyCompare.applyQuotaSnapshot(cmpState, {
    accountScopeKey: account, fetchedAtMs: dayStart, isFresh: true,
    pools: { [main]: { buckets: { '5h': { remainingFraction: 1.0, resetAtMs: null }, weekly: { remainingFraction: 1.0, resetAtMs: null } } } }
  });
  dailyCompare.applyQuotaSnapshot(cmpState, {
    accountScopeKey: account, fetchedAtMs: dayStart + 60000, isFresh: true,
    pools: { [main]: { buckets: { '5h': { remainingFraction: 0.99, resetAtMs: dayStart + 5 * 3600000 }, weekly: { remainingFraction: 0.99, resetAtMs: dayStart + 7 * 86400000 } } } }
  });
  const cmp = dailyCompare.buildDailyComparison(cmpState, account, dayStart + 120000, {});
  assert.equal(cmp.today.tokens, 0);
  assert.equal(cmp.efficiency.today5, null, 'zero real user tokens must yield null efficiency instead of 0 tokens/pp');
  assert.equal(cmp.efficiency.today7, null);

  // 5. buildUsageOverviewReconciliation excludes tagged probe calls by default.
  const recon = core.buildUsageOverviewReconciliation([
    { callId: 'c_probe', cascadeId: deletedProbeCid, isQuotaAutoStartProbe: true, inputTokens: 1000, outputTokens: 20, status: 'final', date: '2026-12-19' },
    { callId: 'c_real', cascadeId: realQuestionCid, inputTokens: 2000, outputTokens: 100, status: 'final', date: '2026-12-19' }
  ]);
  assert.equal(recon.requests.total, 1);
  assert.equal(recon.tokens.grandTotal, 2100);
});

test('summarizeQuotaAutoStartStatus exposes PII-free per-pool armed, cooldown, in-flight, paused and account-scoped states for Phase 2 badges', async () => {
  // Default off.
  const off = core.summarizeQuotaAutoStartStatus({});
  assert.equal(off.enabled, false);
  assert.equal(off.blockReason, 'weekly_disabled');
  assert.equal(off.pools[main].state, 'off');
  assert.equal(off.pools[main].armed, false);
  assert.deepEqual(off.pools[main].watchWindows, []);

  // Armed with 7D only vs 7D+5H, active cooldown mirroring, lease expiry, circuit breaker and per-account isolation.
  const maskA = '…' + account.slice(-4);
  const maskB = '…' + other.slice(-4);
  const statusInput = {
    config: { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [main, third] },
    pendingCleanup: 1,
    cooldowns: [
      { account: maskA, poolKey: main, windowKey: 'weekly', untilMs: now + 30 * minute, reason: 'verified' },
      { account: maskA, poolKey: third, windowKey: 'weekly', untilMs: now + 30 * minute, leaseUntilMs: now + 2 * minute, reason: 'pending' },
      { account: maskB, untilMs: now + 6 * 60 * minute, reason: 'http_429' }
    ],
    audit: [
      { atMs: now - 1000, account: maskA, poolKey: main, windowKey: 'weekly', modelId: lite.modelId, durationMs: 15000, result: 'verified', verified: true }
    ]
  };

  const sumA = core.summarizeQuotaAutoStartStatus(statusInput, { nowMs: now, accountScopeKey: account });
  assert.equal(sumA.enabled, true);
  assert.equal(sumA.accountBlocked, false);
  assert.equal(sumA.pendingCleanup, 1);
  assert.equal(sumA.pools[main].state, 'cooldown');
  assert.equal(sumA.pools[main].windows.weekly.state, 'cooldown');
  assert.equal(sumA.pools[main].windows['5h'].state, 'cooldown');
  assert.equal(sumA.pools[main].lastAttempt?.verified, true);
  assert.equal(sumA.pools[third].state, 'in_flight');
  assert.equal(sumA.pools[carbon].state, 'off');
  assert.equal(JSON.stringify(sumA).includes(account), false);
  assert.equal(JSON.stringify(sumA).includes('@'), false);

  // After lease expires (3m) but before cooldown expires (30m), pending degrades cleanly from in_flight to cooldown.
  const afterLease = core.summarizeQuotaAutoStartStatus(statusInput, { nowMs: now + 3 * minute, accountScopeKey: account });
  assert.equal(afterLease.pools[third].state, 'cooldown');

  // After cooldown expires (31m), both selected pools return to armed.
  const afterCooldown = core.summarizeQuotaAutoStartStatus(statusInput, { nowMs: now + 31 * minute, accountScopeKey: account });
  assert.equal(afterCooldown.pools[main].state, 'armed');
  assert.equal(afterCooldown.pools[main].armed, true);
  assert.equal(afterCooldown.pools[third].state, 'armed');

  // Account B has an active HTTP 429 block; Account A was unaffected.
  const sumB = core.summarizeQuotaAutoStartStatus(statusInput, { nowMs: now, accountScopeKey: other });
  assert.equal(sumB.accountBlocked, true);
  assert.equal(sumB.accountBlockedReason, 'http_429');
  assert.equal(sumB.pools[main].state, 'paused');
  assert.equal(sumB.pools[third].state, 'paused');

  // Controller getStatus() embeds summary and renderer exposes read-only surface.
  const c = controllerFixture();
  await c.evaluate();
  const ctrlStatus = c.ctrl.getStatus(account);
  assert.equal(ctrlStatus.ok, true);
  assert.equal(ctrlStatus.summary?.pools?.[main]?.state, 'cooldown');
  assert.equal(JSON.stringify(ctrlStatus).includes(account), false);

  const rendererSrc = fs.readFileSync(path.join(__dirname, '../lib/meter-renderer.js'), 'utf8');
  assert.ok(rendererSrc.includes('function getQuotaAutoStartSummary('));
  assert.ok(rendererSrc.includes('quotaAutoStart: getQuotaAutoStartSummary()'));
  assert.match(rendererSrc, /\n    getQuotaAutoStartSummary,/, 'expose both the account scope and timestamp arguments');

  // clearCooldown(scope) returns a summary scoped to that account, not polluted by another account's block.
  const multiCtrl = controllerFixture();
  await multiCtrl.evaluate({ accountScopeKey: account });
  multiCtrl.ctrl.blockAccount(other, 'http_429');
  const clearedA = multiCtrl.ctrl.clearCooldown(account);
  assert.equal(clearedA.ok, true);
  assert.equal(clearedA.summary.accountBlocked, false);
  assert.equal(clearedA.summary.pools[main].state, 'armed');
  const statusB = multiCtrl.ctrl.getStatus(other);
  assert.equal(statusB.summary.accountBlocked, true);
  assert.equal(statusB.summary.accountBlockedReason, 'http_429');
});

test('distinct stateDir !== agDir resolves probe registry across collector APIs, and adopted chats retaining probe tag stay intact in summary DB and live collect()', async () => {
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-split-ag-'));
  const agCliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-split-cli-'));
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-split-state-'));
  const splitProbeCid = 'aaaa1111-2222-3333-4444-555555555555';
  const summaryProbeCid = 'bbbb1111-2222-3333-4444-555555555555';
  const adoptedTaggedCid = 'cccc1111-2222-3333-4444-555555555555';
  const untitledTaggedCid = 'dddd1111-2222-3333-4444-555555555555';

  // Write quota_autostart_state_v1.json ONLY in stateDir (distinct from agDir).
  fs.writeFileSync(path.join(stateDir, api.QUOTA_AUTOSTART_STATE_FILE), JSON.stringify({
    schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [],
    probeIds: [{ id: splitProbeCid, atMs: now }]
  }));

  // Direct classifier semantics for leftover tag + renamed title.
  assert.equal(core.isQuotaAutoStartProbeConversation({ annotations: { title: 'My Real Task', tags: [tag] } }), false);
  assert.equal(core.isQuotaAutoStartProbeConversation({ title: 'My Real Task', tags: [tag] }), false);
  assert.equal(core.isQuotaAutoStartProbeConversation({ tags: [tag] }), true);
  assert.equal(core.isQuotaAutoStartProbeConversation({ annotations: { title, tags: [tag] } }), true);
  assert.equal(core.isQuotaAutoStartProbeConversation({ name: 'conversations/probe-1', annotations: { title, tags: [tag] } }), true);
  assert.equal(core.isQuotaAutoStartProbeConversation({ name: 'event_foo', tags: [tag] }), true);
  assert.equal(core.isQuotaAutoStartProbeConversation({ isQuotaAutoStartProbe: true, title: 'My Real Task' }), true);

  // Populate conversation_summaries.db with a probe row and an adopted renamed row.
  const { DatabaseSync } = require('node:sqlite');
  const sumDb = new DatabaseSync(path.join(agDir, 'conversation_summaries.db'));
  try {
    sumDb.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, workspace_uris TEXT, project_id TEXT, step_count INTEGER, status TEXT, killed INTEGER)');
    const ins = sumDb.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    ins.run(summaryProbeCid, title, '?', '', '', 2, 'IDLE', 0);
    ins.run(adoptedTaggedCid, 'Renamed User Chat', '?', '', '', 4, 'IDLE', 0);
  } finally {
    sumDb.close();
  }

  const prevEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;
  try {
    // 1. recordModelCalls with { agDir } ONLY (no stateDir) still reads stateDir and blocks splitProbeCid.
    const r = collector.recordModelCalls([
      {
        callId: 'resp_split_probe', cascadeId: splitProbeCid, model: 'gemini-3.8-flash-lite',
        inputTokens: 1500, outputTokens: 12, totalTokens: 1512, date: '2026-12-19',
        created_at: '2026-12-19T08:00:00.000Z', timestamp: Date.parse('2026-12-19T08:00:00.000Z'),
        accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
      },
      {
        callId: 'resp_adopted_tagged', cascadeId: adoptedTaggedCid, model: 'gemini-3.8-flash',
        sessionTitle: 'Renamed User Chat', tags: [tag],
        inputTokens: 8000, outputTokens: 400, totalTokens: 8400, date: '2026-12-18',
        created_at: '2026-12-18T12:00:00.000Z', timestamp: Date.parse('2026-12-18T12:00:00.000Z'),
        accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
      }
    ], { agDir, disableSqlite: true });
    assert.equal(r.ok, true);
    const ledger = JSON.parse(fs.readFileSync(path.join(agDir, 'pricing_ledger_v1.json'), 'utf8'));
    assert.equal(ledger.calls.resp_split_probe, undefined, 'probe in separate stateDir must be blocked without explicit stateDir');
    assert.ok(ledger.calls.resp_adopted_tagged, 'adopted chat with renamed title + leftover tag must be recorded');

    // Seed legacy probe calls directly on disk for both splitProbeCid and summaryProbeCid on 2026-12-19.
    ledger.calls.resp_split_legacy = {
      callId: 'resp_split_legacy', cascadeId: splitProbeCid, model: 'gemini-3.8-flash-lite',
      inputTokens: 3000, outputTokens: 20, totalTokens: 3020, date: '2026-12-19',
      created_at: '2026-12-19T09:00:00.000Z', timestamp: Date.parse('2026-12-19T09:00:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    };
    ledger.calls.resp_summary_probe = {
      callId: 'resp_summary_probe', cascadeId: summaryProbeCid, model: 'gemini-3.8-flash-lite',
      inputTokens: 2500, outputTokens: 15, totalTokens: 2515, date: '2026-12-19',
      created_at: '2026-12-19T09:05:00.000Z', timestamp: Date.parse('2026-12-19T09:05:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    };
    fs.writeFileSync(path.join(agDir, 'pricing_ledger_v1.json'), JSON.stringify(ledger));

    // 2. summarizeAccountWindowUsage with { agDir } ONLY excludes splitProbeCid from separate stateDir.
    const win = collector.summarizeAccountWindowUsage({
      agDir, accountScopeKey: account, poolKey: main,
      startMs: Date.parse('2026-12-19T00:00:00.000Z'), endMs: Date.parse('2026-12-19T23:59:59.000Z'),
      disableSqlite: true
    });
    assert.equal(win.requestCount, 1);
    assert.equal(win.totalTokens, 2515);

    // 3. collectTokenHistoryAsync with { agDir, agCliDir } ONLY excludes both splitProbeCid and summaryProbeCid while preserving adoptedTaggedCid.
    const hist = await collector.collectTokenHistoryAsync({
      agDir, agCliDir, disableSqlite: true, force: true, skipHostFetch: true,
      livePlanStatus: { status: 'identified', tierKey: 'pro', tierName: 'Pro', email: 'user@example.invalid', cascadeModelConfigs: [] }
    });
    assert.equal(hist.dailyMap['2026-12-19'], undefined);
    assert.equal(hist.dailyMap['2026-12-18']?.total, 8400);
    assert.equal(hist.usageBilling.titles[adoptedTaggedCid], 'Renamed User Chat');

    // 4. mergeRendererTaskQuotaObservation & collectTaskQuotaIntradayBuckets resolve stateDir without explicit option.
    const tqRes = collector.mergeRendererTaskQuotaObservation({
      sessionId: splitProbeCid,
      observation: { taskId: splitProbeCid + '::user_0', sessionId: splitProbeCid, windows: { weekly: { status: 'observed', realDeltaPp: 1 } } }
    });
    assert.equal(tqRes.merged, false);
    assert.equal(tqRes.reason, 'quota_autostart_probe');

    const todayStartMs = new Date(2026, 11, 19).getTime();
    const yesterdayStartMs = new Date(2026, 11, 18).getTime();
    const tqIntraday = collector.collectTaskQuotaIntradayBuckets({
      todayKey: '2026-12-19', yesterdayKey: '2026-12-18', todayStartMs, yesterdayStartMs,
      options: {
        taskQuotaHistory: {
          schemaVersion: 1,
          sessions: [{
            sessionId: splitProbeCid,
            entries: [{ taskId: splitProbeCid + '::user_0', sessionId: splitProbeCid, accountScopeKey: account, endedAtMs: todayStartMs + 60000, windows: { weekly: { status: 'observed', realDeltaPp: 2 } } }]
          }]
        }
      }
    });
    assert.equal(tqIntraday[account], undefined);

    // 5. live collect(): untitled tagged probe with "只回复ok" prompt IS flagged as probe; adopted chat with renamed title + leftover tag is NOT.
    const runCollectFixture = (cid, traj) => collector.collect('http://127.0.0.1:41999', cid, {
      force: true,
      csrfToken: 'test-token',
      sessionFetch: async (url) => {
        const method = String(url).split('/').pop();
        if (method === 'GetAllCascadeTrajectories') return { ok: true, status: 200, text: async () => JSON.stringify({ trajectorySummaries: {} }) };
        if (method === 'GetCascadeTrajectory') return { ok: true, status: 200, text: async () => JSON.stringify(traj) };
        if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({
              generatorMetadata: [{
                responseId: 'gm_' + cid,
                stepIndices: [1],
                chatModel: { model: 'gemini-3.8-flash-lite', usage: { inputTokens: 800, outputTokens: 20 } }
              }]
            })
          };
        }
        if (method === 'GetUserStatus') return { ok: true, status: 200, text: async () => JSON.stringify({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }) };
        return { ok: true, status: 200, text: async () => '{}' };
      }
    });

    const taggedProbeScan = await runCollectFixture(untitledTaggedCid, {
      status: 'IDLE',
      numTotalSteps: 1,
      numTotalGeneratorMetadata: 1,
      annotations: { tags: [tag] },
      trajectory: { cascadeId: untitledTaggedCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
    });
    assert.equal(taggedProbeScan.isQuotaAutoStartProbe, true, 'untitled tagged probe with "只回复ok" fallback title must stay flagged as probe');
    assert.equal(taggedProbeScan.recentGeneratorCalls[0]?.isQuotaAutoStartProbe, true);

    const adoptedScan = await runCollectFixture(adoptedTaggedCid, {
      status: 'IDLE',
      numTotalSteps: 1,
      numTotalGeneratorMetadata: 1,
      annotations: { title: 'My Real Task', tags: [tag] },
      trajectory: { cascadeId: adoptedTaggedCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
    });
    assert.equal(Boolean(adoptedScan.isQuotaAutoStartProbe), false, 'renamed adopted chat with leftover tag must NOT be classified as probe');
    assert.equal(Boolean(adoptedScan.recentGeneratorCalls[0]?.isQuotaAutoStartProbe), false);
  } finally {
    if (prevEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevEnv;
  }
});

test('read-only status isolates identical masked suffixes before redaction and never accepts an invalid scope', async t => {
  const { opts, save, action, log } = hostFixture(t);
  save(config);
  const collision = 'acct_111111111111cdef';
  const c = controllerFixture({ stateDir: opts.stateDir });
  await c.evaluate();
  c.ctrl.blockAccount(collision, 'http_429');
  const mine = c.ctrl.getStatus(account);
  assert.equal(mine.summary.accountBlocked, false);
  assert.equal(mine.summary.pools[main].state, 'cooldown');
  const scoped = await action('status', { accountScopeKey: collision });
  assert.equal(scoped.scoped, true);
  assert.equal(scoped.summary.accountBlockedReason, 'http_429');
  assert.equal(scoped.cooldowns.length, 1);
  assert.equal(scoped.summary.pools[main].lastAttempt, null);
  assert.deepEqual(scoped.audit, []);
  assert.doesNotMatch(JSON.stringify(scoped), /acct_|@/);
  assert.equal((await action('status', { accountScopeKey: '…cdef' })).ok, false);
  assert.equal((await action('status')).cooldowns.length, 2);
  assert.equal((await action('status')).audit.length, 1);
  const cleared = c.ctrl.clearCooldown(account);
  assert.equal(cleared.summary.pools[main].state, 'armed');
  assert.equal(cleared.audit.length, 1, 'the settings history is still available after clearing');
  assert.equal(c.ctrl.getStatus(collision).summary.accountBlocked, true);
  assert.deepEqual(log, [], 'reading status never calls the host or starts a model');
});

test('all-pool minimal model selection ranks helium ahead of neon, demotes orchestrators to bottom, and honors effort tiers', () => {
  const pick = (pool, models) => api.selectMinimalModelForPool(models, pool);

  // 1. shared_gemini_main: flash-lite (0) < flash (1) < hydrogen (2) < helium (3) < neon (4) < unknown (5) < orchestrator/ultra (6)
  const flashLite = { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' };
  const flashMain = { modelId: 'gemini-4-flash', label: 'Gemini Flash' };
  const hydrogenLow = { modelId: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)' };
  const heliumLow = { modelId: 'gemini-helium-low', label: 'Gemini Helium (Low)' };
  const heliumMedium = { modelId: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' };
  const heliumHigh = { modelId: 'gemini-helium-high', label: 'Gemini Helium (High)' };
  const heliumXHigh = { modelId: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)' };
  const neonMinimal = { modelId: 'gemini-4-neon-minimal', label: 'Gemini Neon (Minimal)' };
  const neonHigh = { modelId: 'gemini-4-neon-high', label: 'Gemini Neon (High)' };
  const unknownMain = { modelId: 'gemini-future-low', sharedGroupKey: main };
  const orchestratorNeon = { modelId: 'orchestrator-neon', label: 'Orchestrator (Neon)' };
  const placeholderHeliumLow = { modelId: 'MODEL_PLACEHOLDER_M558', label: 'Gemini Helium (Low)' };
  const placeholderNeonHigh = { modelId: 'MODEL_PLACEHOLDER_M532', label: 'Gemini Neon (High)' };
  const placeholderOrchNeon = { modelId: 'MODEL_PLACEHOLDER_M537', label: 'Orchestrator (Neon)' };

  assert.equal(pick(main, [orchestratorNeon, neonHigh, heliumLow, hydrogenLow, flashMain, flashLite])?.modelId, flashLite.modelId);
  assert.equal(pick(main, [orchestratorNeon, neonHigh, heliumLow, hydrogenLow, flashMain])?.modelId, flashMain.modelId);
  assert.equal(pick(main, [orchestratorNeon, neonHigh, heliumLow, hydrogenLow])?.modelId, hydrogenLow.modelId);
  // Key regression: helium-low MUST outrank neon-high and even neon-minimal.
  assert.equal(pick(main, [orchestratorNeon, neonHigh, heliumLow])?.modelId, heliumLow.modelId);
  assert.equal(pick(main, [neonMinimal, heliumLow])?.modelId, heliumLow.modelId);
  assert.equal(pick(main, [placeholderOrchNeon, placeholderNeonHigh, placeholderHeliumLow])?.modelId, placeholderHeliumLow.modelId);
  // Same-family effort ordering: low (1) < medium (3) < high/xhigh (4).
  assert.equal(pick(main, [heliumXHigh, heliumHigh, heliumMedium, heliumLow])?.modelId, heliumLow.modelId);
  assert.equal(pick(main, [heliumXHigh, heliumHigh, heliumMedium])?.modelId, heliumMedium.modelId);
  // Orchestrator stays strictly below both neon and unknown families (rank 6 > rank 5 > rank 4).
  assert.equal(pick(main, [orchestratorNeon, neonHigh])?.modelId, neonHigh.modelId);
  assert.equal(pick(main, [orchestratorNeon, unknownMain])?.modelId, unknownMain.modelId);
  assert.equal(pick(main, [orchestratorNeon])?.modelId, orchestratorNeon.modelId);

  // 2. shared_3p_pool: gpt-oss-120b non-high (0) < haiku (1) < sonnet (2) < gpt-oss-120b-high (3) < opus (6)
  const gptOssLow = { modelId: 'gpt-oss-120b-low', label: 'GPT-OSS 120B (Low)' };
  const gptOssHigh = { modelId: 'gpt-oss-120b-high', label: 'GPT-OSS 120B (High)' };
  const haiku3p = { modelId: 'claude-haiku-4', label: 'Claude Haiku' };
  const sonnet3p = { modelId: 'claude-sonnet-5', label: 'Claude Sonnet' };
  const sonnetThinking3p = { modelId: 'claude-sonnet-5-thinking', label: 'Claude Sonnet (Thinking)' };
  const opus3p = { modelId: 'claude-opus-5', label: 'Claude Opus' };

  assert.equal(pick(third, [opus3p, sonnet3p, haiku3p, gptOssHigh, gptOssLow])?.modelId, gptOssLow.modelId);
  assert.equal(pick(third, [opus3p, sonnet3p, haiku3p, gptOssHigh])?.modelId, haiku3p.modelId);
  assert.equal(pick(third, [opus3p, sonnetThinking3p, sonnet3p, gptOssHigh])?.modelId, sonnet3p.modelId);
  assert.equal(pick(third, [opus3p, gptOssHigh])?.modelId, gptOssHigh.modelId);

  // 3. shared_gemini_carbon: carbon minimal (0) < low (1) < default (2) < medium (3) < high (4) << orchestrator-carbon (6)
  const carbonMinimal = { modelId: 'gemini-4-carbon-minimal', label: 'Gemini Carbon (Minimal)' };
  const carbonLow = { modelId: 'gemini-4-carbon-low', label: 'Gemini Carbon (Low)' };
  const carbonDefault = { modelId: 'gemini-4-carbon', label: 'Gemini Carbon' };
  const carbonMedium = { modelId: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' };
  const carbonHigh = { modelId: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)' };
  const orchestratorCarbon = { modelId: 'orchestrator-carbon', label: 'Orchestrator (Carbon)' };
  const placeholderOrchCarbon = { modelId: 'MODEL_PLACEHOLDER_M667', label: 'Orchestrator (Carbon)' };

  assert.equal(pick(carbon, [orchestratorCarbon, carbonHigh, carbonMedium, carbonLow])?.modelId, carbonLow.modelId);
  assert.equal(pick(carbon, [orchestratorCarbon, carbonHigh, carbonMedium, carbonDefault, carbonLow, carbonMinimal])?.modelId, carbonMinimal.modelId);
  assert.equal(pick(carbon, [orchestratorCarbon, carbonHigh, carbonMedium, carbonDefault])?.modelId, carbonDefault.modelId);
  assert.equal(pick(carbon, [orchestratorCarbon, carbonHigh, carbonMedium])?.modelId, carbonMedium.modelId);
  assert.equal(pick(carbon, [orchestratorCarbon, placeholderOrchCarbon, carbonHigh])?.modelId, carbonHigh.modelId);
});

test('bidirectional isolation for "只回复ok": probe variants are 100% excluded while real user "只回复ok" chats are 100% preserved across collect, history, ledger, heatmap and task quota', async () => {
  const quotaLedger = require('../lib/meter-quota-ledger');
  const agDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-ok-isolation-ag-'));
  const agCliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-ok-isolation-cli-'));
  const probeDay = '2026-12-20';
  const realDay = '2026-12-21';

  const titledOkProbeCid = '1111aaaa-2222-3333-4444-555555555555';
  const untitledTaggedOkProbeCid = '2222aaaa-2222-3333-4444-555555555555';
  const deletedOkProbeCid = '3333aaaa-2222-3333-4444-555555555555';
  const realDefaultOkTitleCid = '4444bbbb-2222-3333-4444-555555555555';
  const realCustomOkTitleCid = '5555bbbb-2222-3333-4444-555555555555';

  // Persist only the deleted probe ID in quota_autostart_state_v1.json (orphans already cleared).
  fs.writeFileSync(path.join(agDir, api.QUOTA_AUTOSTART_STATE_FILE), JSON.stringify({
    schemaVersion: 1,
    windows: {},
    blocks: {},
    orphans: [],
    audit: [],
    probeIds: [{ id: deletedOkProbeCid, atMs: Date.parse(probeDay + 'T08:00:00.000Z') }]
  }));
  const knownProbeIds = api.readKnownProbeConversationIds(agDir);
  assert.equal(knownProbeIds.has(deletedOkProbeCid), true);

  // 1. Direct classifier assertions: probes => true; real user "只回复ok" (default or custom title) => false.
  assert.equal(core.isQuotaAutoStartProbeConversation({ annotations: { title, tags: [tag] } }), true);
  assert.equal(core.isQuotaAutoStartProbeConversation({ annotations: { tags: [tag] } }), true);
  assert.equal(core.isQuotaAutoStartProbeCall({ cascadeId: deletedOkProbeCid, sessionTitle: '只回复ok' }, knownProbeIds), true);

  for (const realMeta of [
    { title: '只回复ok' },
    { annotations: { title: '只回复ok', tags: [] } },
    { title: '连通性快速自检', preview: '只回复ok' },
    { annotations: { title: '连通性快速自检', tags: ['work'] } },
    {}
  ]) {
    assert.equal(core.isQuotaAutoStartProbeConversation(realMeta), false, JSON.stringify(realMeta));
  }
  assert.equal(core.isQuotaAutoStartProbeCall({
    callId: 'call_real_default_ok',
    cascadeId: realDefaultOkTitleCid,
    sessionTitle: '只回复ok',
    inputTokens: 1200,
    outputTokens: 4
  }, knownProbeIds), false);
  assert.equal(core.isQuotaAutoStartProbeCall({
    callId: 'call_real_custom_ok',
    cascadeId: realCustomOkTitleCid,
    sessionTitle: '连通性快速自检',
    firstUserMessage: '只回复ok',
    inputTokens: 2400,
    outputTokens: 6
  }, knownProbeIds), false);

  // 2. live collect() bidirectional verification (all mocked, zero real host calls).
  const runCollectMock = (cid, traj, usage) => collector.collect('http://127.0.0.1:41998', cid, {
    force: true,
    agDir,
    stateDir: agDir,
    csrfToken: 'test-token',
    sessionFetch: async (url) => {
      const method = String(url).split('/').pop();
      if (method === 'GetAllCascadeTrajectories') return { ok: true, status: 200, text: async () => JSON.stringify({ trajectorySummaries: {} }) };
      if (method === 'GetCascadeTrajectory') return { ok: true, status: 200, text: async () => JSON.stringify(traj) };
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        return {
          ok: true, status: 200,
          text: async () => JSON.stringify({
            generatorMetadata: [{
              responseId: 'gm_ok_' + cid,
              stepIndices: [1],
              chatModel: { model: 'gemini-helium-low', usage }
            }]
          })
        };
      }
      if (method === 'GetUserStatus') return { ok: true, status: 200, text: async () => JSON.stringify({ userStatus: { cascadeModelConfigData: { clientModelConfigs: [] } } }) };
      return { ok: true, status: 200, text: async () => '{}' };
    }
  });

  const titledProbeCollect = await runCollectMock(titledOkProbeCid, {
    status: 'IDLE',
    numTotalSteps: 1,
    numTotalGeneratorMetadata: 1,
    annotations: { title, tags: [tag] },
    trajectory: { cascadeId: titledOkProbeCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
  }, { inputTokens: 600, outputTokens: 2 });
  assert.equal(titledProbeCollect.isQuotaAutoStartProbe, true);
  assert.equal(titledProbeCollect.recentGeneratorCalls[0]?.isQuotaAutoStartProbe, true);

  const untitledProbeCollect = await runCollectMock(untitledTaggedOkProbeCid, {
    status: 'IDLE',
    numTotalSteps: 1,
    numTotalGeneratorMetadata: 1,
    annotations: { tags: [tag] },
    trajectory: { cascadeId: untitledTaggedOkProbeCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
  }, { inputTokens: 550, outputTokens: 2 });
  assert.equal(untitledProbeCollect.isQuotaAutoStartProbe, true);
  assert.equal(untitledProbeCollect.recentGeneratorCalls[0]?.isQuotaAutoStartProbe, true);

  const realDefaultCollect = await runCollectMock(realDefaultOkTitleCid, {
    status: 'IDLE',
    numTotalSteps: 1,
    numTotalGeneratorMetadata: 1,
    trajectory: { cascadeId: realDefaultOkTitleCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
  }, { inputTokens: 1800, outputTokens: 5 });
  assert.equal(Boolean(realDefaultCollect.isQuotaAutoStartProbe), false);
  assert.equal(Boolean(realDefaultCollect.recentGeneratorCalls[0]?.isQuotaAutoStartProbe), false);
  assert.equal(realDefaultCollect.session.title, '只回复ok');
  assert.equal(realDefaultCollect.session.firstUserMessage, '只回复ok');
  assert.equal(realDefaultCollect.recentGeneratorCalls[0]?.totalTokens, 1805);

  const realCustomCollect = await runCollectMock(realCustomOkTitleCid, {
    status: 'IDLE',
    numTotalSteps: 1,
    numTotalGeneratorMetadata: 1,
    annotations: { title: '连通性快速自检' },
    trajectory: { cascadeId: realCustomOkTitleCid, steps: [{ userInput: { userResponse: '只回复ok' } }], generatorMetadata: [{}] }
  }, { inputTokens: 2600, outputTokens: 8 });
  assert.equal(Boolean(realCustomCollect.isQuotaAutoStartProbe), false);
  assert.equal(Boolean(realCustomCollect.recentGeneratorCalls[0]?.isQuotaAutoStartProbe), false);
  assert.equal(realCustomCollect.session.title, '连通性快速自检');
  assert.equal(realCustomCollect.session.firstUserMessage, '只回复ok');
  assert.equal(realCustomCollect.recentGeneratorCalls[0]?.totalTokens, 2608);

  // 3. recordModelCalls rejects all three probe variants while persisting both real "只回复ok" sessions.
  const rec = collector.recordModelCalls([
    {
      callId: 'resp_ok_probe_titled',
      cascadeId: titledOkProbeCid,
      sessionTitle: title,
      tags: [tag],
      model: 'gemini-helium-low',
      inputTokens: 600, outputTokens: 2, totalTokens: 602,
      date: probeDay, created_at: probeDay + 'T08:00:00.000Z', timestamp: Date.parse(probeDay + 'T08:00:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    },
    {
      callId: 'resp_ok_probe_untitled',
      cascadeId: untitledTaggedOkProbeCid,
      tags: [tag],
      model: 'gemini-helium-low',
      inputTokens: 550, outputTokens: 2, totalTokens: 552,
      date: probeDay, created_at: probeDay + 'T08:05:00.000Z', timestamp: Date.parse(probeDay + 'T08:05:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    },
    {
      callId: 'resp_ok_probe_deleted',
      cascadeId: deletedOkProbeCid,
      model: 'gemini-helium-low',
      inputTokens: 700, outputTokens: 3, totalTokens: 703,
      date: probeDay, created_at: probeDay + 'T08:10:00.000Z', timestamp: Date.parse(probeDay + 'T08:10:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    },
    {
      callId: 'resp_real_ok_default',
      cascadeId: realDefaultOkTitleCid,
      sessionTitle: '只回复ok',
      model: 'gemini-helium-low',
      inputTokens: 1800, outputTokens: 5, totalTokens: 1805,
      date: realDay, created_at: realDay + 'T09:00:00.000Z', timestamp: Date.parse(realDay + 'T09:00:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    },
    {
      callId: 'resp_real_ok_custom',
      cascadeId: realCustomOkTitleCid,
      sessionTitle: '连通性快速自检',
      model: 'gemini-helium-low',
      inputTokens: 2600, outputTokens: 8, totalTokens: 2608,
      date: realDay, created_at: realDay + 'T10:00:00.000Z', timestamp: Date.parse(realDay + 'T10:00:00.000Z'),
      accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
    }
  ], { agDir, stateDir: agDir, disableSqlite: true });
  assert.equal(rec.ok, true);

  const ledgerFile = path.join(agDir, 'pricing_ledger_v1.json');
  const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
  assert.equal(ledger.calls.resp_ok_probe_titled, undefined);
  assert.equal(ledger.calls.resp_ok_probe_untitled, undefined);
  assert.equal(ledger.calls.resp_ok_probe_deleted, undefined);
  assert.ok(ledger.calls.resp_real_ok_default);
  assert.ok(ledger.calls.resp_real_ok_custom);

  // Also inject a pre-existing legacy deleted-probe call on disk to verify read-side filtering in history & quota ledger.
  ledger.calls.resp_ok_probe_legacy_disk = {
    callId: 'resp_ok_probe_legacy_disk',
    cascadeId: deletedOkProbeCid,
    model: 'gemini-helium-low',
    inputTokens: 1400, outputTokens: 4, totalTokens: 1404,
    date: probeDay, created_at: probeDay + 'T08:12:00.000Z', timestamp: Date.parse(probeDay + 'T08:12:00.000Z'),
    accountScopeKey: account, accountAttributionConfidence: 'session_window_verified', status: 'final'
  };
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger));

  // Populate conversation files and transcripts for all 5 conversations.
  fs.mkdirSync(path.join(agDir, 'conversations'), { recursive: true });
  for (const cid of [titledOkProbeCid, untitledTaggedOkProbeCid, deletedOkProbeCid, realDefaultOkTitleCid, realCustomOkTitleCid]) {
    fs.writeFileSync(path.join(agDir, 'conversations', cid + '.pb'), 'stub');
  }
  const writeTx = (cid, lines) => {
    const dir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'transcript.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  };
  writeTx(titledOkProbeCid, [
    { type: 'USER_INPUT', role: 'user', content: '只回复ok', title, tags: [tag], created_at: probeDay + 'T08:00:00.000Z' },
    { id: 'resp_ok_probe_titled', cascadeId: titledOkProbeCid, title, tags: [tag], model: 'gemini-helium-low', input_tokens: 600, output_tokens: 2, created_at: probeDay + 'T08:00:02.000Z' }
  ]);
  writeTx(untitledTaggedOkProbeCid, [
    { type: 'USER_INPUT', role: 'user', content: '只回复ok', tags: [tag], created_at: probeDay + 'T08:05:00.000Z' },
    { id: 'resp_ok_probe_untitled', cascadeId: untitledTaggedOkProbeCid, tags: [tag], model: 'gemini-helium-low', input_tokens: 550, output_tokens: 2, created_at: probeDay + 'T08:05:02.000Z' }
  ]);
  writeTx(realDefaultOkTitleCid, [
    { type: 'USER_INPUT', role: 'user', content: '只回复ok', created_at: realDay + 'T09:00:00.000Z' },
    { id: 'resp_real_ok_default', cascadeId: realDefaultOkTitleCid, model: 'gemini-helium-low', input_tokens: 1800, output_tokens: 5, created_at: realDay + 'T09:00:02.000Z' }
  ]);
  writeTx(realCustomOkTitleCid, [
    { type: 'USER_INPUT', role: 'user', content: '只回复ok', metadata: { title: '连通性快速自检' }, created_at: realDay + 'T10:00:00.000Z' },
    { id: 'resp_real_ok_custom', cascadeId: realCustomOkTitleCid, metadata: { title: '连通性快速自检' }, model: 'gemini-helium-low', input_tokens: 2600, output_tokens: 8, created_at: realDay + 'T10:00:02.000Z' }
  ]);

  // 4. collectTokenHistoryAsync: probe day completely invisible; real day & both titles 100% preserved.
  const history = await collector.collectTokenHistoryAsync({
    agDir, agCliDir, stateDir: agDir, disableSqlite: true, force: true, skipHostFetch: true,
    livePlanStatus: { status: 'identified', tierKey: 'pro', tierName: 'Pro', email: 'user@example.invalid', cascadeModelConfigs: [] }
  });
  assert.equal(history.dailyMap[probeDay], undefined, 'probe-only "只回复ok" day must NOT appear in dailyMap/heatmap');
  assert.equal(history.dailyMap[realDay]?.total, 1805 + 2608, 'real user "只回复ok" sessions must preserve 100% tokens');
  assert.equal(history.summary.activeDaysCount, 1);
  assert.equal(history.sources.desktop.conversationsCount, 2);
  assert.equal(history.sources.desktop.transcriptsCount, 2);
  assert.equal(history.usageBilling.titles[realDefaultOkTitleCid], '只回复ok');
  assert.equal(history.usageBilling.titles[realCustomOkTitleCid], '连通性快速自检');
  assert.equal(Object.values(history.usageBilling.titles || {}).includes(title), false);
  assert.equal(history.recentRequestLogs.some(r => [titledOkProbeCid, untitledTaggedOkProbeCid, deletedOkProbeCid].includes(r.cascadeId)), false);
  assert.equal(history.usageByAccount[account]?.dailyMap?.[probeDay], undefined);
  assert.equal(history.usageByAccount[account]?.dailyMap?.[realDay]?.total, 1805 + 2608);

  // 5. Quota period ledger (6H slots / heatmap breakdown) excludes probes and preserves real user "只回复ok" tokens.
  const ledgerSummary = quotaLedger.queryQuotaPeriodSummary({
    agDir, stateDir: agDir, accountScopeKey: account, windowKey: 'weekly',
    startDayYmd: probeDay, endDayYmd: realDay, tzOffsetMinutes: 0
  });
  assert.equal(ledgerSummary.ok, true);
  assert.equal(ledgerSummary.tokenSlots[probeDay], undefined, 'quota ledger must exclude deleted "只回复ok" probe');
  const realSlotTotal = (Array.isArray(ledgerSummary.tokenSlots[realDay]) ? ledgerSummary.tokenSlots[realDay] : [])
    .reduce((acc, n) => acc + (Number(n) || 0), 0);
  assert.equal(realSlotTotal, 1805 + 2608, 'quota ledger must retain 100% tokens for real user "只回复ok" chats');

  // 6. Task quota ledger rejects probe sessions and accepts real user "只回复ok" sessions.
  const probeTq = collector.mergeRendererTaskQuotaObservation({
    sessionId: deletedOkProbeCid,
    observation: { taskId: deletedOkProbeCid + '::user_0', sessionId: deletedOkProbeCid, windows: { weekly: { status: 'observed', realDeltaPp: 1 } } }
  }, { stateDir: agDir });
  assert.equal(probeTq.merged, false);
  assert.equal(probeTq.reason, 'quota_autostart_probe');

  const realTq = collector.mergeRendererTaskQuotaObservation({
    sessionId: realDefaultOkTitleCid,
    observation: {
      taskId: realDefaultOkTitleCid + '::user_0',
      sessionId: realDefaultOkTitleCid,
      sessionTitle: '只回复ok',
      accountScopeKey: account,
      windows: { weekly: { status: 'observed', realDeltaPp: 1 } }
    }
  }, { stateDir: agDir });
  assert.equal(realTq.merged, true);
});
