'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');

const cliUi = require('../lib/meter-cli-ui');
const launcher = require('../lib/meter-cli-launcher');
const companion = require('../lib/meter-cli-companion');

function makeTempDir(prefix = 'acv-w25-pro1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { agent: false }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let body = null;
        try { body = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, raw, body });
      });
    }).on('error', reject);
  });
}

function createDashboardVmHarness(fetchHandler) {
  const html = cliUi.renderDashboardHtml({ csrfToken: 'w25-csrf-token-1234', lang: 'zh-CN' });
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 1);
  const scriptCode = scriptMatches[scriptMatches.length - 1][1];

  const elements = new Map();
  const makeEl = (id) => {
    const classes = new Set();
    const listeners = new Map();
    const el = {
      id,
      innerHTML: '',
      innerText: '',
      value: '',
      style: {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) {
            classes.add(c);
          } else {
            classes.delete(c);
          }
        }
      },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch: (ev, eventObj) => {
        for (const fn of listeners.get(ev) || []) fn(eventObj);
      },
      getAttribute: (name) => (name === 'data-theme' ? (el._theme || 'dark') : null),
      setAttribute: (name, val) => { if (name === 'data-theme') el._theme = val; }
    };
    elements.set(id, el);
    return el;
  };

  for (const id of [
    'targeted-session-host', 'session-container', 'filter-session-count', 'filter-session-query',
    'filter-session-status', 'sort-session-by', 'cross-session-stats',
    'kpi-today-tokens', 'kpi-month-tokens', 'kpi-cache-rate', 'kpi-cache-tokens',
    'kpi-source-ratio', 'kpi-active-sessions', 'kpi-total-sessions',
    'timeline-modal', 'timeline-modal-title', 'timeline-modal-meta', 'timeline-modal-body',
    'timeline-btn-close', 'context-modal', 'modal-model-title', 'modal-model-id',
    'modal-mode-select', 'modal-preset-select', 'modal-limit-input',
    'modal-btn-cancel', 'modal-btn-save', 'modal-btn-clear',
    'btn-refresh', 'btn-toggle-theme'
  ]) {
    makeEl(id);
  }
  elements.get('filter-session-status').value = 'all';
  elements.get('sort-session-by').value = 'recent';

  const docListeners = new Map();
  const scheduledTimers = new Map();
  let nextTimerId = 1;
  const fetchCalls = [];
  const pendingFetches = [];

  const sandbox = {
    URL,
    URLSearchParams,
    Math,
    Number,
    String,
    Array,
    Object,
    Date,
    Promise,
    JSON,
    encodeURIComponent,
    isNaN,
    alert: () => {},
    navigator: {},
    window: {
      location: { href: 'http://127.0.0.1:56780/', search: '' },
      history: { replaceState() {} }
    },
    document: {
      hidden: false,
      documentElement: makeEl('html-root'),
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => {
        if (sel === 'meta[name="cli-ui-csrf-token"]') {
          return { getAttribute: (n) => (n === 'content' ? 'w25-csrf-token-1234' : null) };
        }
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
      createElement: () => ({ value: '', style: {}, select() {}, remove() {} }),
      body: { appendChild() {} },
      execCommand: () => true
    },
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      scheduledTimers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      scheduledTimers.delete(id);
    },
    fetch: (url, opts) => {
      fetchCalls.push({ url, opts });
      const p = Promise.resolve().then(() => fetchHandler(url, opts));
      pendingFetches.push(p);
      return p;
    }
  };

  vm.runInNewContext(scriptCode, sandbox);
  return {
    html,
    elements,
    docListeners,
    fetchCalls,
    waitForFetches: async () => {
      await Promise.allSettled(pendingFetches.slice());
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    dispatchDocEvent: (ev, eventObj) => {
      for (const fn of docListeners.get(ev) || []) fn(eventObj);
    }
  };
}

function writeTranscriptWithWorkspace(rootDir, cascadeId, workspaceDir) {
  const logsDir = path.join(rootDir, 'brain', cascadeId, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const content = [
    JSON.stringify({
      step_index: 0,
      type: 'SYSTEM_PROMPT',
      content: `Command Working Directory: ${workspaceDir}\nActive Workspaces:\n- ${workspaceDir}`
    })
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), content, 'utf8');
}

test('R25-01: /api/usage and dashboard loadData strictly separate today, month, and all KPI totals', async (t) => {
  const root = makeTempDir('acv-w25-usage-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const agCliDir = path.join(root, 'cli');
  const agDir = path.join(root, 'desktop');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(agCliDir, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });

  const fixedNow = new Date('2026-12-20T14:00:00.000Z');
  const writeUsageTranscript = (dir, id, rows) => {
    const logs = path.join(dir, 'brain', id, '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  };

  writeUsageTranscript(agCliDir, '11111111-1111-4111-8111-111111111111', [
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon',
      created_at: '2026-12-20T10:00:00.000Z',
      input_tokens: 1000,
      cache_creation_tokens: 8000,
      cache_read_tokens: 1000,
      output_tokens: 500
    }
  ]);

  writeUsageTranscript(agDir, '22222222-2222-4222-8222-222222222222', [
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon',
      created_at: '2026-12-05T10:00:00.000Z',
      input_tokens: 4000,
      cache_creation_tokens: 10000,
      cache_read_tokens: 6000,
      output_tokens: 2000
    }
  ]);

  writeUsageTranscript(agDir, '33333333-3333-4333-8333-333333333333', [
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon',
      created_at: '2026-11-15T10:00:00.000Z',
      input_tokens: 15000,
      cache_creation_tokens: 22000,
      cache_read_tokens: 13000,
      output_tokens: 5000
    }
  ]);

  const realSpawnSpy = t.mock.method(cp, 'spawn', () => {
    throw new Error('real browser spawn must never execute');
  });

  const srv = await cliUi.startCliUiServer({
    port: 0,
    noOpen: true,
    stateDir,
    agCliDir,
    agDir,
    wslRoots: [],
    now: fixedNow,
    tzOffsetMinutes: 0
  });
  t.after(() => srv.close());

  const [todayRes, monthRes, allRes] = await Promise.all([
    httpGetJson(`http://127.0.0.1:${srv.port}/api/usage?period=today`),
    httpGetJson(`http://127.0.0.1:${srv.port}/api/usage?period=month`),
    httpGetJson(`http://127.0.0.1:${srv.port}/api/usage`)
  ]);

  assert.equal(todayRes.status, 200);
  assert.equal(monthRes.status, 200);
  assert.equal(allRes.status, 200);

  assert.equal(todayRes.body.totals.totalTokens, 10500);
  assert.equal(monthRes.body.totals.totalTokens, 32500);
  assert.equal(allRes.body.totals.totalTokens, 87500);
  assert.equal(allRes.body.todayTotals.totalTokens, 10500);
  assert.equal(allRes.body.monthTotals.totalTokens, 32500);
  assert.equal(allRes.body.allTotals.totalTokens, 87500);
  assert.equal(allRes.body.periods.today.totals.totalTokens, 10500);
  assert.equal(allRes.body.periods.month.totals.totalTokens, 32500);
  assert.equal(allRes.body.periods.all.totals.totalTokens, 87500);

  const harness = createDashboardVmHarness(async (url) => {
    const resp = await httpGetJson(`http://127.0.0.1:${srv.port}${url}`);
    return { json: async () => resp.body };
  });
  await harness.waitForFetches();

  const requestedUsageUrls = harness.fetchCalls.map((c) => c.url).filter((u) => u.startsWith('/api/usage'));
  assert.ok(requestedUsageUrls.includes('/api/usage?period=today'));
  assert.ok(requestedUsageUrls.includes('/api/usage?period=month'));
  assert.ok(requestedUsageUrls.includes('/api/usage'));

  assert.equal(harness.elements.get('kpi-today-tokens').innerText, '10.5K');
  assert.equal(harness.elements.get('kpi-month-tokens').innerText, '本月: 32.5K · 全量: 87.5K');
  assert.equal(harness.elements.get('kpi-cache-rate').innerText, '25.0%');
  assert.match(harness.elements.get('kpi-cache-tokens').innerText, /20\.0K/);
  assert.match(harness.elements.get('kpi-cache-tokens').innerText, /40\.0K/);

  assert.equal(realSpawnSpy.mock.callCount(), 0);
});

test('R25-01: cache hit rate includes cacheCreationTokens/cacheWriteTokens in denominator and never leaks allTotals into today KPI', async () => {
  const directCreation = cliUi.computeUsageCacheHitRate({
    inputTokens: 1000,
    cacheTokens: 1000,
    cacheCreationTokens: 8000
  });
  assert.equal(directCreation.denominator, 10000);
  assert.equal(directCreation.rateText, '10.0');

  const directWriteAlias = cliUi.computeUsageCacheHitRate({
    inputTokens: 500,
    cacheReadTokens: 1500,
    cacheWriteTokens: 8000
  });
  assert.equal(directWriteAlias.denominator, 10000);
  assert.equal(directWriteAlias.rateText, '15.0');

  const zeroTodayHarness = createDashboardVmHarness(async (url) => {
    if (url === '/api/sessions') {
      return { json: async () => ({ ok: true, sessions: [] }) };
    }
    if (url === '/api/usage?period=today') {
      return { json: async () => ({ ok: true, totals: { totalTokens: 0, inputTokens: 0, cacheTokens: 0, cacheCreationTokens: 0 } }) };
    }
    if (url === '/api/usage?period=month') {
      return { json: async () => ({ ok: true, totals: { totalTokens: 50000, inputTokens: 1000, cacheTokens: 1000, cacheWriteTokens: 8000 } }) };
    }
    if (url === '/api/usage') {
      return {
        json: async () => ({
          ok: true,
          totals: { totalTokens: 250000, inputTokens: 1000, cacheTokens: 1000, cacheWriteTokens: 8000 },
          sourceBreakdown: { cli: 120000, desktop: 130000 }
        })
      };
    }
    return { json: async () => ({ ok: false }) };
  });
  await zeroTodayHarness.waitForFetches();

  assert.equal(zeroTodayHarness.elements.get('kpi-today-tokens').innerText, '0');
  assert.equal(zeroTodayHarness.elements.get('kpi-month-tokens').innerText, '本月: 50.0K · 全量: 250.0K');
  assert.equal(zeroTodayHarness.elements.get('kpi-cache-rate').innerText, '10.0%');

  const missingTodayHarness = createDashboardVmHarness(async (url) => {
    if (url === '/api/sessions') {
      return { json: async () => ({ ok: true, sessions: [] }) };
    }
    if (url === '/api/usage') {
      return {
        json: async () => ({
          ok: true,
          totals: { totalTokens: 999000, inputTokens: 1000, cacheTokens: 1000, cacheCreationTokens: 8000 }
        })
      };
    }
    return { json: async () => ({ ok: false }) };
  });
  await missingTodayHarness.waitForFetches();

  assert.equal(missingTodayHarness.elements.get('kpi-today-tokens').innerText, '--');
  assert.equal(missingTodayHarness.elements.get('kpi-month-tokens').innerText, '全量: 999.0K');
  assert.equal(missingTodayHarness.elements.get('kpi-cache-rate').innerText, '10.0%');
});

test('R25-01: readRunningUiServer preserves lock on EPERM, removes lock only on ESRCH, and Escape handler guards IME composition', (t) => {
  const tmpDir = makeTempDir('acv-w25-lock-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const lockFile = cliUi.getCliUiLockFilePath(tmpDir);
  const lockData = { port: 57991, pid: 44444, url: 'http://127.0.0.1:57991' };
  cliUi.writeRunningUiServer(lockData, tmpDir);
  assert.equal(fs.existsSync(lockFile), true);

  const onEperm = cliUi.readRunningUiServer(tmpDir, {
    _kill: () => {
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    }
  });
  assert.deepEqual(onEperm, lockData);
  assert.equal(fs.existsSync(lockFile), true);

  const onEsrch = cliUi.readRunningUiServer(tmpDir, {
    _kill: () => {
      const err = new Error('no such process');
      err.code = 'ESRCH';
      throw err;
    }
  });
  assert.equal(onEsrch, null);
  assert.equal(fs.existsSync(lockFile), false);

  const realSpawnSpy = t.mock.method(cp, 'spawn', () => {
    throw new Error('real browser spawn must never execute');
  });
  assert.equal(
    cliUi.openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
      platform: 'win32',
      env: { AG_METER_TEST_MODE: '1' }
    }),
    false
  );
  assert.equal(realSpawnSpy.mock.callCount(), 0);

  const harness = createDashboardVmHarness(async () => ({ json: async () => ({ ok: false }) }));
  const tlModal = harness.elements.get('timeline-modal');
  const ctxModal = harness.elements.get('context-modal');
  tlModal.classList.add('open');
  ctxModal.classList.add('open');

  harness.dispatchDocEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 27 });
  assert.equal(tlModal.classList.contains('open'), true);
  assert.equal(ctxModal.classList.contains('open'), true);

  harness.dispatchDocEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 229 });
  assert.equal(tlModal.classList.contains('open'), true);
  assert.equal(ctxModal.classList.contains('open'), true);

  harness.dispatchDocEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(tlModal.classList.contains('open'), false);
  assert.equal(ctxModal.classList.contains('open'), true);

  harness.dispatchDocEvent('keydown', { key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(ctxModal.classList.contains('open'), false);
});

test('R25-02: resolveCliWorkspace falls back across isolated profile, agCliDir/brain, and agDir/brain with 256-entry LRU cache', async (t) => {
  const root = makeTempDir('acv-w25-ws-');
  t.after(() => {
    launcher.conversationWorkspaces.clear();
    fs.rmSync(root, { recursive: true, force: true });
  });

  launcher.conversationWorkspaces.clear();

  const homeDir = path.join(root, 'home');
  const agCliDir = path.join(homeDir, '.gemini', 'antigravity-cli');
  const profilesDir = path.join(agCliDir, 'profiles');
  const agDir = path.join(homeDir, '.gemini', 'antigravity');

  const wsCliPrimary = path.join(root, 'ws-cli-primary');
  const wsProfileA = path.join(root, 'ws-profile-a');
  const wsProfileTarget = path.join(root, 'ws-profile-target');
  const wsDesktop = path.join(root, 'ws-desktop');
  for (const dir of [homeDir, agCliDir, profilesDir, agDir, wsCliPrimary, wsProfileA, wsProfileTarget, wsDesktop]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const cliOnlyId = 'aaaaaaaa-1111-4111-8111-111111111111';
  writeTranscriptWithWorkspace(agCliDir, cliOnlyId, wsCliPrimary);
  const resCliOnly = await launcher.resolveCliWorkspace({
    cascadeId: cliOnlyId,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(resCliOnly.ok, true);
  assert.equal(resCliOnly.source, 'conversation_transcript');
  assert.equal(path.resolve(resCliOnly.cwd), path.resolve(wsCliPrimary));

  const profileOnlyId = 'bbbbbbbb-2222-4222-8222-222222222222';
  const profileADir = path.join(profilesDir, 'alice_example_com');
  writeTranscriptWithWorkspace(profileADir, profileOnlyId, wsProfileA);
  const resProfileOnly = await launcher.resolveCliWorkspace({
    cascadeId: profileOnlyId,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(resProfileOnly.ok, true);
  assert.equal(resProfileOnly.source, 'conversation_transcript');
  assert.equal(path.resolve(resProfileOnly.cwd), path.resolve(wsProfileA));

  const priorityId = 'cccccccc-3333-4333-8333-333333333333';
  const targetProfileDir = path.join(profilesDir, 'target_example_com');
  writeTranscriptWithWorkspace(targetProfileDir, priorityId, wsProfileTarget);
  writeTranscriptWithWorkspace(agCliDir, priorityId, wsCliPrimary);
  writeTranscriptWithWorkspace(agDir, priorityId, wsDesktop);

  launcher.conversationWorkspaces.clear();
  const resTargetAccount = await launcher.resolveCliWorkspace({
    cascadeId: priorityId,
    account: 'target@example.com',
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(path.resolve(resTargetAccount.cwd), path.resolve(wsProfileTarget));

  launcher.conversationWorkspaces.clear();
  const resCliOverDesktop = await launcher.resolveCliWorkspace({
    cascadeId: priorityId,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(path.resolve(resCliOverDesktop.cwd), path.resolve(wsCliPrimary));

  const desktopOnlyId = 'dddddddd-4444-4444-8444-444444444444';
  writeTranscriptWithWorkspace(agDir, desktopOnlyId, wsDesktop);
  const resDesktopFallback = await launcher.resolveCliWorkspace({
    cascadeId: desktopOnlyId,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(resDesktopFallback.ok, true);
  assert.equal(resDesktopFallback.source, 'conversation_transcript');
  assert.equal(path.resolve(resDesktopFallback.cwd), path.resolve(wsDesktop));

  launcher.conversationWorkspaces.clear();
  assert.equal(launcher.CONVERSATION_WORKSPACES_MAX_ENTRIES, 256);
  for (let i = 0; i < 256; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    launcher.setCachedConversationWorkspace(id, wsCliPrimary);
  }
  assert.equal(launcher.conversationWorkspaces.size, 256);

  const id0 = '00000000-0000-4000-8000-000000000000';
  const id1 = '00000000-0000-4000-8000-000000000001';
  const id256 = '00000000-0000-4000-8000-000000000256';
  const hit0 = await launcher.resolveCliWorkspace({
    cascadeId: id0,
    homeDir,
    agCliDir,
    agDir
  });
  assert.equal(hit0.source, 'conversation_cache');

  launcher.setCachedConversationWorkspace(id256, wsDesktop);
  assert.equal(launcher.conversationWorkspaces.size, 256);
  assert.equal(launcher.conversationWorkspaces.has(id0), true);
  assert.equal(launcher.conversationWorkspaces.has(id1), false);
  assert.equal(launcher.conversationWorkspaces.has(id256), true);
});

test('R25-02: resolveSessionForCwd respects platform path case sensitivity and watcher late-attach active window', (t) => {
  const tmpDir = makeTempDir('acv-w25-resolve-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const now = 1760000000000;
  const linuxScan = {
    sessions: [
      {
        sessionId: 'sess-linux-upper',
        cwd: '/workspace/ProjectA',
        status: 'active',
        lastActiveMs: now - 1000
      }
    ]
  };

  assert.equal(
    companion.resolveSessionForCwd(linuxScan, '/workspace/projecta', {
      platform: 'linux',
      stateDir: tmpDir,
      startTime: now
    }),
    null
  );
  assert.equal(
    companion.resolveSessionForCwd(linuxScan, '/workspace/ProjectA', {
      platform: 'linux',
      stateDir: tmpDir,
      startTime: now
    })?.sessionId,
    'sess-linux-upper'
  );
  assert.equal(
    companion.resolveSessionForCwd(linuxScan, '/workspace/projecta', {
      platform: 'darwin',
      stateDir: tmpDir,
      startTime: now
    })?.sessionId,
    'sess-linux-upper'
  );

  const winScan = {
    sessions: [
      {
        sessionId: 'sess-win-case',
        cwd: 'D:\\Work\\ProjectB',
        status: 'active',
        lastActiveMs: now - 500
      }
    ]
  };
  assert.equal(
    companion.resolveSessionForCwd(winScan, 'd:\\work\\projectb', {
      platform: 'win32',
      stateDir: tmpDir,
      startTime: now
    })?.sessionId,
    'sess-win-case'
  );

  const lateAttachScan = {
    sessions: [
      {
        sessionId: 'sess-stale-old',
        cwd: 'D:\\Work\\LateAttach',
        status: 'stale',
        lastActiveMs: now - 20000
      },
      {
        sessionId: 'sess-thinking-older',
        cwd: 'D:\\Work\\LateAttach',
        status: 'active',
        lastActiveMs: now - 60000
      },
      {
        sessionId: 'sess-thinking-newest',
        cwd: 'D:\\Work\\LateAttach',
        status: 'active',
        lastActiveMs: now - 15000
      }
    ]
  };

  const watcherMatch = companion.resolveSessionForCwd(lateAttachScan, 'D:\\Work\\LateAttach', {
    platform: 'win32',
    stateDir: tmpDir,
    startTime: now,
    mode: 'watcher'
  });
  assert.equal(watcherMatch?.sessionId, 'sess-thinking-newest');

  const wrapperNoLeak = companion.resolveSessionForCwd(lateAttachScan, 'D:\\Work\\LateAttach', {
    platform: 'win32',
    stateDir: tmpDir,
    startTime: now,
    mode: 'wrapper'
  });
  assert.equal(wrapperNoLeak, null);

  const startedOnlyScan = {
    sessions: [
      {
        sessionId: 'sess-started-lock',
        cwd: 'D:\\Work\\StartedOnly',
        status: 'started',
        hasPresenceLock: true,
        lastActiveMs: 0
      }
    ]
  };
  assert.equal(
    companion.resolveSessionForCwd(startedOnlyScan, 'D:\\Work\\StartedOnly', {
      platform: 'win32',
      stateDir: tmpDir,
      startTime: now,
      mode: 'watcher'
    })?.sessionId,
    'sess-started-lock'
  );
});

test('R25-02: runAsWrapper supports --conversation=<id>, rejects dash-prefixed values, and detaches signal/exit listeners on cleanup', (t) => {
  const tmpDir = makeTempDir('acv-w25-wrapper-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  assert.equal(companion.extractConversationIdFromArgs(['--conversation', 'sess-space-1']), 'sess-space-1');
  assert.equal(companion.extractConversationIdFromArgs(['--conversation=sess-eq-2']), 'sess-eq-2');
  assert.equal(companion.extractConversationIdFromArgs(['--conversation', '--model', 'gemini-4']), null);
  assert.equal(companion.extractConversationIdFromArgs(['--conversation=-fake']), null);
  assert.equal(companion.extractConversationIdFromArgs(['--conversation=']), null);
  assert.equal(companion.extractConversationIdFromArgs(['--', '--conversation=pos-arg']), null);

  const makeMockSpawn = (pid) => () => {
    const child = new EventEmitter();
    child.pid = pid;
    child.kill = () => {};
    return child;
  };

  const eqHandle = companion.runCompanion({
    runTarget: 'agy',
    runArgs: ['--conversation=sess-inline-999'],
    cwd: tmpDir,
    stateDir: tmpDir,
    interval: 60000,
    forceInteractive: true,
    noProcessExit: true,
    _spawn: makeMockSpawn(process.pid),
    _writeTitle: () => {}
  });
  const eqBinding = companion.getProcessSessionBinding(process.pid, { stateDir: tmpDir });
  assert.equal(eqBinding?.sessionId, 'sess-inline-999');
  eqHandle.stop();
  assert.equal(companion.getProcessSessionBinding(process.pid, { stateDir: tmpDir }), null);

  const dashHandle = companion.runCompanion({
    runTarget: 'agy',
    runArgs: ['--conversation=-not-an-id'],
    cwd: tmpDir,
    stateDir: tmpDir,
    interval: 60000,
    forceInteractive: true,
    noProcessExit: true,
    _spawn: makeMockSpawn(process.pid),
    _writeTitle: () => {}
  });
  assert.equal(companion.getProcessSessionBinding(process.pid, { stateDir: tmpDir }), null);
  dashHandle.stop();

  const beforeSigInt = process.listenerCount('SIGINT');
  const beforeSigTerm = process.listenerCount('SIGTERM');
  const beforeExit = process.listenerCount('exit');

  for (let i = 0; i < 5; i++) {
    const handle = companion.runCompanion({
      runTarget: 'agy',
      runArgs: ['--conversation=sess-leak-check'],
      cwd: tmpDir,
      stateDir: tmpDir,
      interval: 60000,
      forceInteractive: true,
      noProcessExit: false,
      _spawn: makeMockSpawn(process.pid),
      _writeTitle: () => {}
    });
    assert.equal(process.listenerCount('SIGINT'), beforeSigInt + 1);
    assert.equal(process.listenerCount('SIGTERM'), beforeSigTerm + 1);
    assert.equal(process.listenerCount('exit'), beforeExit + 1);
    handle.stop();
    handle.stop();
    assert.equal(process.listenerCount('SIGINT'), beforeSigInt);
    assert.equal(process.listenerCount('SIGTERM'), beforeSigTerm);
    assert.equal(process.listenerCount('exit'), beforeExit);
  }
});
