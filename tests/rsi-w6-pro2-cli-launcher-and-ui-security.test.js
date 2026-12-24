'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const cp = require('node:child_process');

const {
  DEFAULT_CLI_MODEL,
  sanitizeCliModelName,
  escapeCmdDoubleQuotedValue,
  escapeAppleScriptString,
  isExecutableRegularFile,
  spawnDetachedSafely,
  launchCliSession
} = require('../lib/meter-cli-launcher');

const {
  MAX_POST_BODY_BYTES,
  isLoopbackHostHeader,
  renderDashboardHtml,
  openUrlInDefaultBrowser,
  startCliUiServer
} = require('../lib/meter-cli-ui');

function makeTempDir(prefix = 'acv-r6-sec-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sendRawHttp(port, rawRequest) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.write(rawRequest);
    });
    const chunks = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const [head, ...rest] = text.split('\r\n\r\n');
      const statusLine = (head || '').split('\r\n')[0] || '';
      const statusMatch = statusLine.match(/HTTP\/\d\.\d\s+(\d+)/);
      resolve({
        status: statusMatch ? Number(statusMatch[1]) : 0,
        head,
        body: rest.join('\r\n\r\n')
      });
    });
    socket.on('error', reject);
  });
}

function postJson(port, urlPath, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const bodyBuf = Buffer.isBuffer(payload) ? payload : Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8');
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: urlPath,
      method: 'POST',
      agent: false,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': bodyBuf.length,
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on('error', reject);
    req.end(bodyBuf);
  });
}

test('R6-03: Windows .cmd handles (x86) parentheses cwd, escapes % expansion, and strips control/newline chars', async (t) => {
  assert.equal(escapeCmdDoubleQuotedValue('100%OS%\r\n"bad'), '100%%OS%%bad');
  assert.equal(sanitizeCliModelName('gemini-4%OS%'), DEFAULT_CLI_MODEL);
  assert.equal(sanitizeCliModelName('gemini-4\r\ncalc'), DEFAULT_CLI_MODEL);
  assert.equal(sanitizeCliModelName('gemini-4 & echo pwn'), DEFAULT_CLI_MODEL);
  assert.equal(sanitizeCliModelName('Gemini 4 Carbon (High)'), 'Gemini 4 Carbon (High)');

  const tmpDir = makeTempDir('acv-r6-cmd-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const wsDir = path.join(tmpDir, 'Program Files (x86)', 'work & 100%dir');
  const cliDir = path.join(tmpDir, 'App (x86)', '100%bin');
  const stateDir = path.join(tmpDir, 'state (x86)');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const markerFile = path.join(tmpDir, 'captured-args.txt');
  const fakeCli = path.join(cliDir, 'agy.cmd');
  fs.writeFileSync(fakeCli, `@echo off\r\n> "${markerFile}" echo %*\r\n`, 'utf8');

  const spawnCalls = [];
  const res = await launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: wsDir,
    stateDir,
    helperPath: path.join(tmpDir, 'missing-helper.exe'),
    model: 'gemini-4-carbon-high',
    args: ['--note=100%OS%', 'bad\r\necho injected', '--flag=val(x86)'],
    _spawn: (cmd, args, opts) => {
      spawnCalls.push({ cmd, args, opts });
      return { pid: 90123, unref() {} };
    }
  });

  assert.equal(res.ok, true);
  assert.equal(spawnCalls.length, 1);
  const runnerBat = spawnCalls[0].args[2];
  assert.ok(fs.existsSync(runnerBat));
  const batText = fs.readFileSync(runnerBat, 'utf8');

  assert.equal(batText.includes('if defined AG_CLI_PROBE_FILE ('), false);
  assert.equal(batText.includes('echo %CD%'), false);
  assert.ok(batText.includes('100%%bin'));
  assert.ok(batText.includes('--note=100%%OS%%'));
  assert.equal(batText.includes('echo injected'), false);

  if (process.platform === 'win32') {
    const runWithProbe = cp.spawnSync('cmd.exe', ['/d', '/c', runnerBat], {
      cwd: spawnCalls[0].opts.cwd,
      env: spawnCalls[0].opts.env,
      windowsHide: true,
      encoding: 'utf8'
    });
    assert.equal(runWithProbe.status, 0, `stderr=${runWithProbe.stderr} stdout=${runWithProbe.stdout}`);
    assert.ok(fs.existsSync(res.probeFile));
    assert.equal(fs.readFileSync(res.probeFile, 'utf8').trim(), path.resolve(wsDir));
    assert.ok(fs.existsSync(markerFile));
    const captured = fs.readFileSync(markerFile, 'utf8');
    assert.match(captured, /--note=100%OS%/);
    assert.match(captured, /--flag=val\(x86\)/);
    assert.equal(captured.includes('Windows_NT'), false);

    const runnerBat2Path = path.join(stateDir, 'runner-no-probe.cmd');
    fs.writeFileSync(runnerBat2Path, batText, 'utf8');
    const envWithoutProbe = { ...spawnCalls[0].opts.env };
    delete envWithoutProbe.AG_CLI_PROBE_FILE;
    const runWithoutProbe = cp.spawnSync('cmd.exe', ['/d', '/c', runnerBat2Path], {
      cwd: spawnCalls[0].opts.cwd,
      env: envWithoutProbe,
      windowsHide: true,
      encoding: 'utf8'
    });
    assert.equal(runWithoutProbe.status, 0, `no-probe stderr=${runWithoutProbe.stderr}`);
  }
});

test('R6-03: detached terminal spawn attaches error listener across Win32, macOS, and Linux without crashing process', async (t) => {
  const tmpDir = makeTempDir('acv-r6-spawn-err-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const fakeCli = path.join(tmpDir, 'agy');
  const fakeHelper = path.join(tmpDir, 'helper.exe');
  const linuxBinDir = path.join(tmpDir, 'linux-bin');
  const fakeXterm = path.join(linuxBinDir, 'xterm');
  fs.mkdirSync(linuxBinDir, { recursive: true });
  fs.writeFileSync(fakeCli, '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(fakeHelper, 'MZ', 'utf8');
  fs.writeFileSync(fakeXterm, '#!/bin/sh\n', { mode: 0o755 });

  const capturedErrors = [];
  const makeErroringSpawn = (code) => () => {
    const child = new EventEmitter();
    child.pid = 7777;
    child.unref = () => {};
    setImmediate(() => {
      const err = new Error(`mock ${code}`);
      err.code = code;
      child.emit('error', err);
    });
    return child;
  };

  const winNoHelper = await launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir,
    helperPath: path.join(tmpDir, 'missing.exe'),
    _spawn: makeErroringSpawn('ENOENT'),
    onSpawnError: (err) => capturedErrors.push({ platform: 'win32-no-helper', code: err.code })
  });
  assert.equal(winNoHelper.ok, true);

  const winFallback = await launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir,
    helperPath: fakeHelper,
    _checkNetFx: () => ({ available: true, release: 528040 }),
    _execFile: (_f, _a, _o, cb) => cb(new Error('helper failed'), '', ''),
    _spawn: makeErroringSpawn('EACCES'),
    onSpawnError: (err) => capturedErrors.push({ platform: 'win32-fallback', code: err.code })
  });
  assert.equal(winFallback.ok, true);

  const macRes = await launchCliSession({
    platform: 'darwin',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir,
    _spawn: makeErroringSpawn('ENOENT'),
    onSpawnError: (err) => capturedErrors.push({ platform: 'darwin', code: err.code })
  });
  assert.equal(macRes.ok, true);

  const linuxRes = await launchCliSession({
    platform: 'linux',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: tmpDir,
    env: { PATH: linuxBinDir },
    _spawn: makeErroringSpawn('EACCES'),
    onSpawnError: (err) => capturedErrors.push({ platform: 'linux', code: err.code })
  });
  assert.equal(linuxRes.ok, true);

  await new Promise((r) => setTimeout(r, 40));
  assert.equal(capturedErrors.length, 4);
  assert.deepEqual(
    capturedErrors.map((e) => e.platform).sort(),
    ['darwin', 'linux', 'win32-fallback', 'win32-no-helper']
  );

  const minimalChild = spawnDetachedSafely(() => ({ pid: 42, unref() {} }));
  assert.equal(minimalChild.pid, 42);
});

test('R6-03: macOS AppleScript escapes CR/LF/quotes and Linux rejects directory or non-executable terminal entries', async (t) => {
  assert.equal(escapeAppleScriptString('a\\b"c\r\nd\0e'), 'a\\\\b\\"c\\r\\nde');

  const tmpDir = makeTempDir('acv-r6-mac-linux-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const fakeCli = path.join(tmpDir, 'agy');
  fs.writeFileSync(fakeCli, '#!/bin/sh\n', { mode: 0o755 });

  const macInspect = await launchCliSession({
    platform: 'darwin',
    _inspectAppleScript: true,
    cliPath: fakeCli,
    cwd: tmpDir,
    env: { HTTP_PROXY: 'http://127.0.0.1:7890\r\n" & do shell script "id' }
  });
  assert.equal(macInspect.ok, true);
  const doScriptLines = macInspect.appleScript.split('\n').filter((l) => l.trim().startsWith('do script '));
  assert.equal(doScriptLines.length, 1);
  assert.ok(doScriptLines[0].includes('\\r\\n'));
  assert.equal(macInspect.appleScript.includes('do shell script "id'), false);

  const dir1 = path.join(tmpDir, 'p1');
  const dir2 = path.join(tmpDir, 'p2');
  const dir3 = path.join(tmpDir, 'p3');
  const xtermAsDir = path.join(dir1, 'xterm');
  const xtermNoExec = path.join(dir2, 'xterm');
  const xtermExec = path.join(dir3, 'xterm');
  fs.mkdirSync(xtermAsDir, { recursive: true });
  fs.mkdirSync(dir2, { recursive: true });
  fs.mkdirSync(dir3, { recursive: true });
  fs.writeFileSync(xtermNoExec, '#!/bin/sh\n', 'utf8');
  fs.writeFileSync(xtermExec, '#!/bin/sh\n', { mode: 0o755 });

  const mockFs = {
    statSync: (p) => fs.statSync(p),
    accessSync: (p, mode) => {
      if (path.resolve(p) === path.resolve(xtermNoExec) && (mode & fs.constants.X_OK)) {
        const err = new Error('EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return fs.accessSync(p, mode);
    }
  };

  assert.equal(isExecutableRegularFile(xtermAsDir, mockFs), false);
  assert.equal(isExecutableRegularFile(xtermNoExec, mockFs), false);
  assert.equal(isExecutableRegularFile(xtermExec, mockFs), true);

  const spawned = [];
  const linuxOk = await launchCliSession({
    platform: 'linux',
    cliPath: fakeCli,
    cwd: tmpDir,
    env: { PATH: [dir1, dir2, dir3].join(path.delimiter) },
    _fs: mockFs,
    _spawn: (cmd, args) => {
      spawned.push({ cmd, args });
      return { pid: 5001, unref() {} };
    }
  });
  assert.equal(linuxOk.ok, true);
  assert.equal(spawned.length, 1);
  assert.equal(path.resolve(spawned[0].cmd), path.resolve(xtermExec));

  const linuxNone = await launchCliSession({
    platform: 'linux',
    cliPath: fakeCli,
    cwd: tmpDir,
    env: { PATH: [dir1, dir2].join(path.delimiter) },
    _fs: mockFs,
    _spawn: () => {
      throw new Error('must not spawn when no executable terminal exists');
    }
  });
  assert.equal(linuxNone.ok, false);
  assert.equal(linuxNone.code, 'NO_TERMINAL_EMULATOR');
});

test('R6-04: Dashboard HTML prevents stored DOM XSS, removes inline onclick, handles Windows backslash cwd, serializes polling, and guards timeline races + Escape', async () => {
  const html = renderDashboardHtml({ csrfToken: 'csrf-demo-token-abcdef' });
  const htmlOutsideScript = html.replace(/<script>[\s\S]*?<\/script>/gi, '');
  assert.equal(/onclick\s*=/i.test(htmlOutsideScript), false);
  assert.equal(/<[^>]+onclick\s*=/i.test(html), false);
  assert.equal(/\bsetInterval\s*\(/.test(html), false);
  assert.ok(html.includes('<meta name="cli-ui-csrf-token" content="csrf-demo-token-abcdef">'));
  assert.ok(html.includes('X-CLI-UI-CSRF-Token'));
  assert.ok(html.includes('visibilitychange'));
  assert.ok(html.includes('timelineRequestSeq'));

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch && scriptMatch[1]);

  const elements = new Map();
  const makeEl = (id) => {
    const classes = new Set();
    const listeners = new Map();
    const el = {
      id,
      value: '',
      innerHTML: '',
      innerText: '',
      dataset: {},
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
  let timelineFetchA = null;
  let timelineFetchB = null;
  const fetchCalls = [];

  const evilCwd = 'C:\\users\\alice\\<img src=x onerror=alert(1)>';
  const evilSession = {
    sessionId: 'sess-win-1',
    shortId: '"><script>alert(2)</script>',
    cwd: evilCwd,
    model: 'gemini-4-carbon',
    modelLabel: '<svg onload=alert(3)>Model',
    status: 'active" onmouseover="alert(4)',
    contextPercent: 45,
    contextUsedTokens: 45000,
    contextLimitTokens: 100000,
    contextRemainingTokens: 55000,
    sessionTotalTokens: 45000,
    lastActiveMs: Date.now()
  };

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
          return { getAttribute: (n) => (n === 'content' ? 'csrf-demo-token-abcdef' : null) };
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
      if (url === '/api/sessions') {
        return Promise.resolve({ json: () => Promise.resolve({ ok: true, sessions: [evilSession] }) });
      }
      if (url === '/api/usage') {
        return Promise.resolve({ json: () => Promise.resolve({ ok: true, totals: { totalTokens: 100, inputTokens: 50, cacheTokens: 50 } }) });
      }
      if (url.startsWith('/api/session-timeline?sessionId=sess-A')) {
        return new Promise((resolve) => {
          timelineFetchA = (payload) => resolve({ json: () => Promise.resolve(payload) });
        });
      }
      if (url.startsWith('/api/session-timeline?sessionId=sess-B')) {
        return new Promise((resolve) => {
          timelineFetchB = (payload) => resolve({ json: () => Promise.resolve(payload) });
        });
      }
      if (url === '/api/context-set') {
        return Promise.resolve({ json: () => Promise.resolve({ ok: true }) });
      }
      return Promise.resolve({ json: () => Promise.resolve({ ok: false }) });
    }
  };

  vm.runInNewContext(scriptMatch[1], sandbox);
  await new Promise((r) => setImmediate(r));

  const gridHtml = elements.get('session-container').innerHTML;
  assert.equal(gridHtml.includes('<img src=x'), false);
  assert.equal(gridHtml.includes('<script>'), false);
  assert.equal(gridHtml.includes('<svg '), false);
  assert.equal(gridHtml.includes('onmouseover='), false);
  assert.equal(/onclick\s*=/i.test(gridHtml), false);
  assert.ok(gridHtml.includes('data-action="open-timeline"'));
  assert.ok(gridHtml.includes('data-session-id="sess-win-1"'));
  assert.ok(gridHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));

  const fakeBtn = {
    dataset: {
      action: 'open-timeline',
      sessionId: 'sess-A',
      shortId: 'sess-A',
      cwd: evilCwd,
      source: 'cli'
    },
    closest: (sel) => (sel === '[data-action]' ? fakeBtn : null)
  };
  elements.get('session-container').dispatch('click', { target: fakeBtn });
  assert.equal(elements.get('timeline-modal').classList.contains('open'), true);
  assert.ok(elements.get('timeline-modal-meta').innerText.includes(evilCwd));

  const fakeBtnB = {
    dataset: {
      action: 'open-timeline',
      sessionId: 'sess-B',
      shortId: 'sess-B',
      cwd: 'C:\\users\\bob\\repo',
      source: 'cli'
    },
    closest: (sel) => (sel === '[data-action]' ? fakeBtnB : null)
  };
  elements.get('session-container').dispatch('click', { target: fakeBtnB });

  timelineFetchB({ ok: true, turns: [{ turnIndex: 1, preview: 'SessionB-Fresh', calls: [] }] });
  await new Promise((r) => setImmediate(r));
  assert.ok(elements.get('timeline-modal-body').innerHTML.includes('SessionB-Fresh'));

  timelineFetchA({ ok: true, turns: [{ turnIndex: 1, preview: 'SessionA-Stale', calls: [] }] });
  await new Promise((r) => setImmediate(r));
  assert.ok(elements.get('timeline-modal-body').innerHTML.includes('SessionB-Fresh'));
  assert.equal(elements.get('timeline-modal-body').innerHTML.includes('SessionA-Stale'), false);

  for (const fn of docListeners.get('keydown') || []) fn({ key: 'Escape' });
  assert.equal(elements.get('timeline-modal').classList.contains('open'), false);

  assert.equal(scheduledTimers.size, 1);
  sandbox.document.hidden = true;
  for (const fn of docListeners.get('visibilitychange') || []) fn();
  assert.equal(scheduledTimers.size, 0);

  const countBeforeResume = fetchCalls.filter((c) => c.url === '/api/sessions').length;
  sandbox.document.hidden = false;
  for (const fn of docListeners.get('visibilitychange') || []) fn();
  await new Promise((r) => setImmediate(r));
  const countAfterResume = fetchCalls.filter((c) => c.url === '/api/sessions').length;
  assert.equal(countAfterResume, countBeforeResume + 1);
  assert.equal(scheduledTimers.size, 1);

  elements.get('modal-model-id').value = 'gemini-4-carbon';
  elements.get('modal-mode-select').value = 'fixed';
  elements.get('modal-limit-input').value = '256000';
  await elements.get('modal-btn-save').onclick();
  const postCall = fetchCalls.find((c) => c.url === '/api/context-set');
  assert.ok(postCall);
  assert.equal(postCall.opts.headers['X-CLI-UI-CSRF-Token'], 'csrf-demo-token-abcdef');
});

test('R6-04: startCliUiServer blocks DNS Rebinding Host, enforces CSRF token, enforces 64KB POST limit, decodes split UTF-8 chunks, and detaches process listeners on close', async (t) => {
  assert.equal(isLoopbackHostHeader('127.0.0.1:56780'), true);
  assert.equal(isLoopbackHostHeader('localhost:56780'), true);
  assert.equal(isLoopbackHostHeader('[::1]:56780'), true);
  assert.equal(isLoopbackHostHeader('evil.example:56780'), false);
  assert.equal(isLoopbackHostHeader('127.0.0.1.evil.example:56780'), false);
  assert.equal(isLoopbackHostHeader('localhost.evil.example'), false);
  assert.equal(isLoopbackHostHeader(''), false);

  const tmpDir = makeTempDir('acv-r6-ui-srv-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const stateDir = path.join(tmpDir, 'state');
  const agCliDir = path.join(tmpDir, 'cli');
  const agDir = path.join(tmpDir, 'ag');

  const beforeExit = process.listenerCount('exit');
  const beforeSigint = process.listenerCount('SIGINT');
  const beforeSigterm = process.listenerCount('SIGTERM');

  const srv = await startCliUiServer({
    port: 0,
    noOpen: true,
    stateDir,
    agCliDir,
    agDir
  });
  t.after(() => srv.close());

  assert.equal(process.listenerCount('exit'), beforeExit + 1);
  assert.equal(process.listenerCount('SIGINT'), beforeSigint + 1);
  assert.equal(process.listenerCount('SIGTERM'), beforeSigterm + 1);
  assert.ok(typeof srv.csrfToken === 'string' && srv.csrfToken.length >= 32);

  for (const badHost of ['evil.example:56780', '127.0.0.1.evil.example', 'localhost.attacker.test:80']) {
    const res = await sendRawHttp(srv.port, `GET /api/status HTTP/1.1\r\nHost: ${badHost}\r\nConnection: close\r\n\r\n`);
    assert.equal(res.status, 403, `Host ${badHost} must be rejected with 403`);
  }

  for (const goodHost of [`127.0.0.1:${srv.port}`, `localhost:${srv.port}`, `[::1]:${srv.port}`]) {
    const res = await sendRawHttp(srv.port, `GET /api/status HTTP/1.1\r\nHost: ${goodHost}\r\nConnection: close\r\n\r\n`);
    assert.equal(res.status, 200, `Host ${goodHost} must succeed`);
  }

  const pageRes = await sendRawHttp(srv.port, `GET / HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nConnection: close\r\n\r\n`);
  assert.equal(pageRes.status, 200);
  assert.ok(pageRes.body.includes(`content="${srv.csrfToken}"`));

  const browserNoToken = await postJson(
    srv.port,
    '/api/context-set',
    { model: 'gemini-4-carbon', mode: 'fixed', limitTokens: 256000 },
    { Origin: `http://127.0.0.1:${srv.port}`, 'User-Agent': 'Mozilla/5.0' }
  );
  assert.equal(browserNoToken.status, 403);

  const wrongToken = await postJson(
    srv.port,
    '/api/context-set',
    { model: 'gemini-4-carbon', mode: 'fixed', limitTokens: 256000 },
    { 'X-CLI-UI-CSRF-Token': 'wrong-token' }
  );
  assert.equal(wrongToken.status, 403);

  const nonJsonCt = await postJson(
    srv.port,
    '/api/context-set',
    JSON.stringify({ model: 'gemini-4-carbon', mode: 'fixed', limitTokens: 256000 }),
    { 'Content-Type': 'text/plain', 'X-CLI-UI-CSRF-Token': srv.csrfToken }
  );
  assert.equal(nonJsonCt.status, 403);

  const validToken = await postJson(
    srv.port,
    '/api/context-set',
    { model: 'gemini-4-carbon', mode: 'fixed', limitTokens: 320000, syncCliSettings: false },
    { Origin: `http://127.0.0.1:${srv.port}`, 'X-CLI-UI-CSRF-Token': srv.csrfToken }
  );
  assert.equal(validToken.status, 200);
  assert.equal(validToken.json.ok, true);
  assert.equal(validToken.json.limitTokens, 320000);

  const splitPayloadBuf = Buffer.from(JSON.stringify({
    model: '模型-中文多字节测试',
    mode: 'fixed',
    limitTokens: 256000,
    syncCliSettings: false
  }), 'utf8');
  const splitIdx = splitPayloadBuf.indexOf(Buffer.from('中', 'utf8')) + 1;
  assert.ok(splitIdx > 1);
  const splitRes = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: srv.port,
      path: '/api/context-set',
      method: 'POST',
      agent: false,
      headers: {
        'Content-Type': 'application/json',
        'X-CLI-UI-CSRF-Token': srv.csrfToken
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.write(splitPayloadBuf.subarray(0, splitIdx));
    setTimeout(() => {
      req.end(splitPayloadBuf.subarray(splitIdx));
    }, 10);
  });
  assert.equal(splitRes.status, 200);
  assert.equal(splitRes.json.ok, true);
  assert.equal(splitRes.json.model, '模型-中文多字节测试');

  const oversizePayload = JSON.stringify({ model: 'x'.repeat(MAX_POST_BODY_BYTES + 1024), mode: 'fixed', limitTokens: 128000 });
  const oversizeRes = await postJson(
    srv.port,
    '/api/context-set',
    oversizePayload,
    { 'X-CLI-UI-CSRF-Token': srv.csrfToken }
  );
  assert.equal(oversizeRes.status, 413);

  const chunkedOversizeRes = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: srv.port,
      path: '/api/context-set',
      method: 'POST',
      agent: false,
      headers: {
        'Content-Type': 'application/json',
        'Transfer-Encoding': 'chunked',
        'X-CLI-UI-CSRF-Token': srv.csrfToken
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, raw: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', (err) => {
      if (err.code === 'ECONNRESET') resolve({ status: 413, raw: '' });
      else reject(err);
    });
    const chunk = Buffer.alloc(16 * 1024, 0x61);
    for (let i = 0; i < 5; i++) {
      if (!req.destroyed) req.write(chunk);
    }
    if (!req.destroyed) req.end();
  });
  assert.equal(chunkedOversizeRes.status, 413);

  srv.close();
  assert.equal(process.listenerCount('exit'), beforeExit);
  assert.equal(process.listenerCount('SIGINT'), beforeSigint);
  assert.equal(process.listenerCount('SIGTERM'), beforeSigterm);

  const strictStateDir = path.join(tmpDir, 'state-strict');
  const strictSrv = await startCliUiServer({
    port: 0,
    noOpen: true,
    requireCsrfToken: true,
    stateDir: strictStateDir,
    agCliDir,
    agDir
  });
  t.after(() => strictSrv.close());
  assert.notEqual(strictSrv.csrfToken, srv.csrfToken);

  const headlessNoTokenStrict = await postJson(
    strictSrv.port,
    '/api/context-set',
    { model: 'gemini-4-carbon', mode: 'fixed', limitTokens: 128000 }
  );
  assert.equal(headlessNoTokenStrict.status, 403);

  strictSrv.server.close();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(process.listenerCount('exit'), beforeExit);
  assert.equal(process.listenerCount('SIGINT'), beforeSigint);
  assert.equal(process.listenerCount('SIGTERM'), beforeSigterm);
});

test('R6-04: openUrlInDefaultBrowser respects AG_METER_TEST_MODE=1 and handles async child error events safely', async (t) => {
  const realSpawnMock = t.mock.method(cp, 'spawn', () => {
    throw new Error('real spawn must never be called');
  });

  assert.equal(openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
    env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' }
  }), false);

  const errors = [];
  const opened = openUrlInDefaultBrowser('http://127.0.0.1:56780/', {
    platform: 'win32',
    env: { ...process.env, AG_NO_BROWSER_OPEN: '', AG_METER_TEST_MODE: '1' },
    onError: (err) => errors.push(err.code),
    spawn: () => {
      const child = new EventEmitter();
      child.unref = () => {};
      setImmediate(() => {
        const err = new Error('spawn ENOENT');
        err.code = 'ENOENT';
        child.emit('error', err);
      });
      return child;
    }
  });
  assert.equal(opened, true);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(errors, ['ENOENT']);
  assert.equal(realSpawnMock.mock.callCount(), 0);
});
