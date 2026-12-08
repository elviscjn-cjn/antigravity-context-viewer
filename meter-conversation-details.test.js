'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ui = fs.readFileSync(path.join(__dirname, 'src/renderer/conversation-details.js'), 'utf8');

test('connector discovery exposes names only and distinguishes missing and unreadable configuration', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidebar-connectors-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const read = () => require('./meter-storage').getConnectorNames(root);
  assert.deepEqual(await read(), { ok: true, connectors: [] });
  const dir = path.join(root, '.gemini', 'config');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'mcp_config.json');
  fs.writeFileSync(file, JSON.stringify({
    mcpServers: {
      Example: { command: 'private-command', args: ['--token=secret'], env: { API_KEY: 'private-value' } }
    }
  }));
  const found = await read();
  assert.deepEqual(found, { ok: true, connectors: ['Example'] });
  const serialized = JSON.stringify(found);
  assert.ok(!serialized.includes('private-command') && !serialized.includes('private-value') && !serialized.includes('--token'));
  fs.writeFileSync(file, JSON.stringify({ mcpServers: null }));
  assert.deepEqual(await read(), { ok: false });
  fs.writeFileSync(file, '{');
  assert.deepEqual(await read(), { ok: false });
});

test('plugin live-host /connector-names endpoint exposes names only without leaking commands or env', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-host-connectors-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cfgDir = path.join(root, '.gemini', 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'mcp_config.json'), JSON.stringify({
    mcpServers: {
      SafeMcp: { command: '/usr/bin/secret-bin', args: ['--secret'], env: { SECRET: 'do-not-leak' } }
    }
  }));
  const prevHome = process.env.USERPROFILE;
  const prevUnixHome = process.env.HOME;
  process.env.USERPROFILE = root;
  process.env.HOME = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevHome;
    if (prevUnixHome === undefined) delete process.env.HOME; else process.env.HOME = prevUnixHome;
  });
  const liveHost = require('./live-host');
  const origin = 'http://127.0.0.1:41999';
  const started = await liveHost.startEmbeddedLiveHost({
    initialOrigins: [origin],
    api: { origin, origins: [origin] }
  });
  t.after(async () => { await started.stop(); });
  const body = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: started.port,
      path: '/connector-names',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': origin,
        'X-AG-Context-Token': started.token
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    });
    req.on('error', reject);
    req.end('{}');
  });
  assert.equal(body.status, 200);
  const parsed = JSON.parse(body.text);
  assert.deepEqual(parsed, { ok: true, connectors: ['SafeMcp'] });
  assert.ok(!body.text.includes('secret-bin') && !body.text.includes('do-not-leak') && !body.text.includes('--secret'));
});

test('conversation details i18n covers all 20 locales without inline three-language branches', () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/i18n.js'), 'utf8');
  const keys = [...i18nSrc.matchAll(/'(convDetails\.[^']+)'\s*:/g)].map(m => m[1]);
  assert.ok(keys.length >= 35, `expected convDetails keys, got ${keys.length}`);
  assert.ok(!/function\s+word\s*\(/.test(ui), 'conversation-details.js should use deps.t instead of inline 3-language word()');
  const localesDir = path.join(__dirname, 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter(f => f.endsWith('.json'));
  assert.equal(localeFiles.length, 17);
  for (const file of localeFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', `${file} missing ${key}`);
      assert.ok(data[key].trim().length > 0, `${file} empty ${key}`);
    }
  }
});

test('conversation details dock alongside plugins, load plugins on demand, preserve state, support split panes and clean up on dispose', t => {
  const browser = [
    process.env.AG_CM_TEST_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find(p => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-workspace-controls-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3 }));
  const file = path.join(tmp, 'ui.html');
  const html = [
    '<div class="agy-sheet" style="display:flex;width:960px;height:370px">',
    '  <div data-testid="aux-pane-split" style="display:flex;flex:1">',
    '    <div data-pane-id="pane-a" data-cascade-id="sid-a">',
    '      <div data-testid="pane-titlebar-toolbar">',
    '        <button id="moreA" data-testid="titlebar-more-actions" aria-expanded="false">More A</button>',
    '        <button id="aux">Aux</button>',
    '      </div>',
    '      <input id="editorA" value="draft" />',
    '    </div>',
    '    <div data-pane-id="pane-b" data-cascade-id="sid-b">',
    '      <div data-testid="pane-titlebar-toolbar">',
    '        <button id="moreB" data-testid="titlebar-more-actions" aria-expanded="false">More B</button>',
    '      </div>',
    '    </div>',
    '    <div id="pluginPane" hidden>Swarm pane</div>',
    '  </div>',
    '</div>',
    '<div data-testid="settings-sidebar"><button data-testid="settings-nav-item-App" onclick="window.appVisits=(window.appVisits||0)+1">App</button></div>',
    '<section id="remote-control">Remote Control<input type="checkbox"></section>'
  ].join('');

  const driver = async function () {
    window.addEventListener('error', e => { window.driverError = e.message; });
    const q = s => document.querySelector(s);
    const assert = (v, k) => { if (!v) throw Error(k); };
    let threshold = 85, compacted = false, remote = false;
    let nativeClicksA = 0, ctxCalls = 0, usedTokens = 123, failNextMount = false;
    let fakeHidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => fakeHidden });

    const action = text => [...document.querySelectorAll('.ag-ws-intro button')].find(b => b.textContent.includes(text));
    const tick = (ms = 25) => new Promise(r => setTimeout(r, ms));

    const controller = createConversationDetails({
      language: () => 'en',
      t: k => CONVERSATION_DETAILS_FALLBACK_COPY[k] || k,
      conversation: trigger => trigger?.closest?.('[data-cascade-id]')?.getAttribute('data-cascade-id') || 'sid-a',
      context: sid => {
        ctxCalls += 1;
        if (failNextMount) { failNextMount = false; throw new Error('simulated drawer failure'); }
        const used = sid === 'sid-b' ? 450 : usedTokens;
        return {
          used,
          limit: 1000,
          threshold,
          automatic: true,
          canCompact: true,
          groups: [
            { label: 'MCP tools', tokens: 23, children: [{ label: 'lookup', tokens: 23 }] },
            { label: 'Messages', tokens: used - 23 }
          ]
        };
      },
      setThreshold: async v => { threshold = v; return { ok: true }; },
      compact: async () => { compacted = true; return true; },
      openSettings() { },
      environment: sid => ({ path: sid === 'sid-b' ? 'repo/beta' : 'repo/alpha', remote }),
      outputs: sid => [sid === 'sid-b' ? 'out/beta.md' : 'out/notes.md'],
      connectors: () => ({ ok: true, connectors: ['Example'] })
    });

    const nativeClose = () => {
      q('#menu')?.remove();
      q('#sub')?.remove();
      q('#moreA').setAttribute('aria-expanded', 'false');
    };
    q('#moreA').onclick = () => {
      nativeClicksA += 1;
      if (q('#menu')) return nativeClose();
      q('#moreA').setAttribute('aria-expanded', 'true');
      q('#moreA').setAttribute('aria-controls', 'menu');
      const menu = document.createElement('div');
      menu.id = 'menu';
      menu.setAttribute('role', 'menu');
      document.body.append(menu);
      menu.innerHTML = '<button data-testid="conversation-rename-menu-item">Rename</button><button data-testid="plugins-submenu-trigger" aria-controls="sub">Plugins</button>';
      menu.onkeydown = e => {
        if (e.key === 'Escape') return nativeClose();
        if (e.key !== 'ArrowRight') return;
        const sub = document.createElement('div');
        sub.id = 'sub';
        sub.setAttribute('role', 'menu');
        document.body.append(sub);
        sub.innerHTML = '<button data-testid="plugins-submenu-item" data-sidecar-id="swarm"><span class="truncate">Swarm</span></button>';
        sub.firstElementChild.onclick = () => { q('#pluginPane').hidden = false; nativeClose(); };
      };
    };
    q('#aux').onclick = () => { q('#pluginPane').hidden = !q('#pluginPane').hidden; };

    const clickTrigger = btn => {
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      btn.click();
    };
    const openDetailsA = async () => { clickTrigger(q('#moreA')); await tick(); };

    // 1. Direct programmatic click still reaches native menu; Shift+Click also bypasses drawer.
    q('#moreA').click();
    assert(q('#menu') && !q('.ag-ws-drawer'), 'original native action');
    nativeClose();
    const shiftEvt = new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true });
    q('#moreA').dispatchEvent(shiftEvt);
    assert(q('#menu') && !q('.ag-ws-drawer'), 'shift-click native menu bypass');
    nativeClose();

    // 2. Opening details must NOT auto-click native menu or steal focus from editor.
    q('#editorA').focus();
    const clicksBeforeOpen = nativeClicksA;
    await openDetailsA();
    assert(nativeClicksA === clicksBeforeOpen, 'opening drawer must not auto-click native menu');
    assert(document.activeElement === q('#editorA'), 'opening drawer must not steal focus');
    assert(q('.ag-ws-plugin-load'), 'on-demand plugin load button should render');
    assert(!q('.ag-ws-plugin'), 'plugins must not auto-probe before user click');

    // 3. Explicit click on Load plugins discovers Swarm and preserves focus without leaving menu open.
    q('.ag-ws-plugin-load').click();
    await tick(60);
    assert(q('.ag-ws-plugin')?.textContent === 'Swarm' && !q('.ag-ws-drawer [data-testid="conversation-rename-menu-item"]'), 'flat plugin list on demand');
    q('.ag-ws-plugin').click();
    await tick(60);
    assert(!q('#pluginPane').hidden && q('.ag-ws-drawer') && !q('#menu'), 'independent panels');

    // 4. Resizing and independent close of aux pane vs details drawer.
    const side = q('.ag-ws-drawer'), pane = q('[data-testid="aux-pane-split"]'), sash = q('.ag-ws-sash');
    const width = side.offsetWidth;
    sash.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert(side.offsetWidth > width && pane.getBoundingClientRect().right <= side.getBoundingClientRect().left + 1, 'resizable adjacent panels');
    q('#aux').click();
    assert(side.isConnected && q('#pluginPane').hidden, 'close aux only');
    q('#aux').click();
    clickTrigger(q('#moreA'));
    assert(!side.isConnected && !q('#pluginPane').hidden, 'close details only');

    // 5. Preserve scroll position & expanded details across updates; stop refresh when hidden.
    await openDetailsA();
    assert(q('.ag-ws-place').textContent === 'repo/alpha', 'pane A local path');
    assert(q('.ag-ws-ctx-title').textContent.includes('12.3%'), 'pane A context usage');
    assert(q('.ag-ws-ctx-metric[data-group="mcp"]').textContent.includes('2.3%'), 'category share');
    const details = q('.ag-ws-ctx-details');
    details.querySelector('summary').click();
    assert(details.open && details.textContent.includes('lookup'), 'expand tools');

    fakeHidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    const callsWhileHiddenStart = ctxCalls;
    await tick(80);
    assert(ctxCalls === callsWhileHiddenStart, 'no refresh while document is hidden');
    usedTokens = 240;
    fakeHidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(40);
    assert(q('.ag-ws-ctx-title').textContent.includes('24%'), 'refresh resumes on visible');
    assert(q('.ag-ws-ctx-details')?.open === true, 'expanded details preserved after refresh');

    // 6. Threshold, compact, outputs, Remote Control, and split pane B isolation.
    q('.ag-ws-ctx-threshold select').value = '65';
    q('.ag-ws-ctx-threshold select').dispatchEvent(new Event('change'));
    await tick();
    assert(threshold === 65, 'threshold');
    q('.ag-ws-ctx-footer button').click();
    await tick();
    assert(compacted, 'compact action');
    assert(q('.ag-ws-output').textContent === 'notes.md', 'outputs');

    clickTrigger(q('#moreB'));
    await tick();
    assert(q('.ag-ws-place').textContent === 'repo/beta', 'split pane B path');
    assert(q('.ag-ws-ctx-title').textContent.includes('45%'), 'split pane B context usage');
    assert(q('.ag-ws-output').textContent === 'beta.md', 'split pane B outputs');

    action('Remote Control').click();
    await tick();
    assert(window.appVisits === 1 && document.activeElement === q('#remote-control') && !q('#remote-control input').checked, 'remote settings locator');

    remote = true;
    await openDetailsA();
    assert(q('.ag-ws-place').textContent === 'cloud', 'remote environment');
    clickTrigger(q('#moreA'));

    // 7. Drawer error gracefully falls back to native more-actions menu.
    remote = false;
    failNextMount = true;
    const clicksBeforeFallback = nativeClicksA;
    await openDetailsA();
    assert(!q('.ag-ws-drawer') && nativeClicksA === clicksBeforeFallback + 1 && q('#menu'), 'drawer failure falls back to native menu');
    nativeClose();

    // 8. Dispose cleans up style, listeners, and restores native trigger.
    controller.dispose();
    assert(!q('#ag-ws-conversation-details-style'), 'style removed on dispose');
    clickTrigger(q('#moreA'));
    assert(q('#menu') && !q('.ag-ws-drawer'), 'native trigger restored after dispose');
  };

  fs.writeFileSync(
    file,
    html + '<script>' + ui + '\n;(' + driver.toString() + ')().then(()=>document.body.textContent="WORKSPACE_TEST_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>'
  );
  const run = spawnSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      '--user-data-dir=' + path.join(tmp, 'profile'),
      '--virtual-time-budget=5000',
      '--dump-dom',
      require('node:url').pathToFileURL(file).href
    ],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 }
  );
  assert.match(run.stdout || '', /<body>WORKSPACE_TEST_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-800));
});
