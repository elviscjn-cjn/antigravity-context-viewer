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
  fs.writeFileSync(file, 'null');
  assert.deepEqual(await read(), { ok: false });
  fs.writeFileSync(file, '[]');
  assert.deepEqual(await read(), { ok: false });

  // 0 字节空文件、纯空白、UTF-8 BOM 及 BOM + 合法 JSON 均不得误报无法读取
  fs.writeFileSync(file, '');
  assert.deepEqual(await read(), { ok: true, connectors: [] });
  fs.writeFileSync(file, '   \r\n\t  ');
  assert.deepEqual(await read(), { ok: true, connectors: [] });
  fs.writeFileSync(file, '\uFEFF');
  assert.deepEqual(await read(), { ok: true, connectors: [] });
  fs.writeFileSync(file, '\uFEFF  \n  ');
  assert.deepEqual(await read(), { ok: true, connectors: [] });
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ mcpServers: { BomServer: { command: 'x' } } }));
  assert.deepEqual(await read(), { ok: true, connectors: ['BomServer'] });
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
    assert(q('.ag-ws-place').textContent === 'Cloud', 'remote environment');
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

test('overview panel and conversation details share one context snapshot, match numbers/categories/threshold copy, isolate session switches and handle post-compact estimate', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/main.js'), 'utf8');
  const compactMod = require('./src/renderer/compact-right-pane.js');
  const rpMod = require('./src/renderer/right-pane-session.js');
  const vm = require('node:vm');
  const sandbox = {};
  vm.runInNewContext(`${ui}\nthis.__chatContextRows = chatContextRows; this.__fallbackCopy = CONVERSATION_DETAILS_FALLBACK_COPY;`, sandbox);

  // 1. main.js 不得在 buildLiveCompactModels 中读取不存在的 state.timeline 或 state.scan?.dbContext
  const compactFnStart = mainSrc.indexOf('function buildLiveCompactModels()');
  assert.ok(compactFnStart >= 0, 'buildLiveCompactModels should exist');
  const compactFnSlice = mainSrc.slice(compactFnStart, compactFnStart + 3500);
  assert.ok(!/\bstate\.timeline\b/.test(compactFnSlice), 'buildLiveCompactModels must not read non-existent state.timeline');
  assert.ok(!/state\.scan\?\.dbContext/.test(compactFnSlice), 'buildLiveCompactModels must not rely on non-existent state.scan?.dbContext');

  // 2. 共用函数必须存在
  assert.equal(typeof compactMod.resolveUnifiedSessionContext, 'function', 'resolveUnifiedSessionContext must be exported');
  assert.equal(typeof compactMod.buildConversationDetailsContextFromModel, 'function', 'buildConversationDetailsContextFromModel must be exported');

  // 3. 同一份会话数据同时生成概览面板模型与会话详情上下文数据，逐项比对
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const latest = { actual: 157000, budget: 785000, model: 'Gemini 4 Neon' };
  const calls = [
    { callId: 'c-1', cascadeId: sessionId, stepIndex: 1, inputTokens: 155000, contextWindowTokens: 155000, model: 'Gemini 4 Neon', timestamp: 1000 }
  ];
  const sessionTimeline = {
    cascadeId: sessionId,
    contextFromDb: {
      usedTokens: 157000,
      maxTokens: 785000,
      groups: [
        { label: 'Chat Messages', tokens: 110000, children: [{ label: '1: USER_INPUT', tokens: 30000 }, { label: '2: PLANNER_RESPONSE', tokens: 80000 }] },
        { label: 'Tools', tokens: 20000, children: [{ label: 'read_file', tokens: 12000 }, { label: 'mcp_fast_search', tokens: 8000 }] },
        { label: 'Mcp Tools', tokens: 2000, children: [{ label: 'mcp_servers', tokens: 2000 }] },
        { label: 'System Prompt', tokens: 15000, children: [] }
      ]
    }
  };
  const rpDetail = rpMod.computeRightPaneSessionDetail({ sessionId, latest, calls });

  const overviewModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId,
    rpDetail,
    latest,
    sessionTimeline
  });
  const drawerCtx = compactMod.buildConversationDetailsContextFromModel(overviewModel, {
    threshold: 85,
    automatic: false,
    canCompact: true
  });
  const drawerRows = sandbox.__chatContextRows(drawerCtx);

  assert.equal(overviewModel.usedTokens, 157000);
  assert.equal(drawerCtx.used, overviewModel.usedTokens, 'used tokens must match between overview and drawer');
  assert.equal(drawerCtx.limit, overviewModel.limitTokens, 'limit tokens must match between overview and drawer');
  assert.equal(drawerCtx.usedPct, overviewModel.usedPct, 'used percentage must match between overview and drawer');

  const ovByKey = Object.fromEntries(overviewModel.rows.map(r => [r.key, r.tokens]));
  const drByKey = Object.fromEntries(drawerRows.filter(r => r.value != null).map(r => [r.key, r.value]));
  assert.equal(ovByKey.messages, 110000);
  assert.equal(drByKey.messages, ovByKey.messages, 'messages tokens must match');
  assert.equal(ovByKey.systemTools, 12000);
  assert.equal(drByKey.tools, ovByKey.systemTools, 'system tools tokens must match');
  assert.equal(ovByKey.mcpTools, 8000);
  assert.equal(drByKey.mcp, ovByKey.mcpTools, 'MCP tools tokens must match');
  assert.equal(ovByKey.unaccounted, 10000);
  assert.equal(drByKey.unaccounted, ovByKey.unaccounted, 'unaccounted tokens must match');

  // 4. 插件未设阈值时，侧栏选项应显示 Auto（自动）且底部不得写 "Auto-compaction is off" / "自动压缩已关闭"
  assert.equal(sandbox.__fallbackCopy['convDetails.auto'], 'Auto');
  assert.ok(!/is off/i.test(sandbox.__fallbackCopy['convDetails.autoCompactDefault'] || 'is off'), 'footer fallback must not claim auto-compaction is off');
  assert.ok(!ui.includes("tr('convDetails.off')"), 'threshold select should use convDetails.auto instead of convDetails.off');
  assert.ok(!ui.includes("tr('convDetails.autoCompactOff')"), 'footer should not render autoCompactOff when client default compaction is active');

  // 5. 切换会话时，属于旧会话的 sessionTimeline 不得被当前会话借用
  const switchedSessionId = '22222222-2222-4222-8222-222222222222';
  const switchedSnap = compactMod.resolveUnifiedSessionContext({
    sessionId: switchedSessionId,
    latest: { actual: 9000, budget: 512000 },
    sessionTimeline
  });
  assert.equal(switchedSnap.timelineMatched, false, 'stale sessionTimeline from previous session must be rejected');
  assert.equal(switchedSnap.dbContext, null, 'stale dbContext must not leak into switched session');
  assert.equal(switchedSnap.usedTokens, 9000);

  // 6. 压缩刚完成且旧 dbContext 停留在压缩前高位时，两边都采用压缩后估算值并跳过旧库分类
  const postCompactLatest = { compacted: true, actual: null, postCompactEstimate: 48000, budget: 785000, model: 'Gemini 4 Neon' };
  const postCompactRp = rpMod.computeRightPaneSessionDetail({ sessionId, latest: postCompactLatest, calls });
  const postCompactOverview = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId,
    rpDetail: postCompactRp,
    latest: postCompactLatest,
    sessionTimeline,
    breakdown: {
      source: 'estimated',
      items: [
        { key: 'user', median: 12000, count: 1 },
        { key: 'assistant', median: 28000, count: 1 },
        { key: 'system', median: 8000, count: 1 }
      ]
    }
  });
  const postCompactDrawer = compactMod.buildConversationDetailsContextFromModel(postCompactOverview, {
    threshold: 85,
    automatic: false,
    canCompact: true
  });
  assert.equal(postCompactOverview.usedTokens, 48000);
  assert.equal(postCompactDrawer.used, 48000);
  assert.equal(postCompactOverview.breakdownSourceKind, 'estimated', 'stale pre-compact db groups must be skipped');
  const postDrawerRows = sandbox.__chatContextRows(postCompactDrawer);
  assert.equal(postDrawerRows.find(r => r.key === 'messages')?.value, 40000);
});

test('conversation details and project memory have no hardcoded English labels (Skills, Remote Control, cloud) across all 20 locales', () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/i18n.js'), 'utf8');
  const pmSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/project-memory.js'), 'utf8');
  assert.ok(!/skills:\s*['"]Skills['"]/.test(ui), 'skills label must use convDetails.catSkills i18n key');
  assert.ok(!/addAction\(\s*['"]remote['"]\s*,\s*['"]Remote Control['"]/.test(ui), 'Remote Control button must use convDetails.remoteControl i18n key');
  assert.ok(!/label\s*=\s*remote\s*\?\s*['"]cloud['"]/.test(ui) && ui.includes("tr('convDetails.remoteCloud')"), 'remote place label must use convDetails.remoteCloud i18n key');

  const requiredNewKeys = ['convDetails.catSkills', 'convDetails.remoteControl', 'convDetails.remoteCloud'];
  for (const key of requiredNewKeys) {
    assert.ok(i18nSrc.includes(`'${key}'`), `i18n.js missing ${key}`);
  }
  assert.ok(i18nSrc.includes("'convDetails.remoteControl'") && /'convDetails\.remoteControl'[\s\S]{0,160}'zh-TW':\s*'遠端控制'/.test(i18nSrc), 'zh-TW remoteControl must be Traditional Chinese 遠端控制');

  const pmKeys = [...pmSrc.matchAll(/'(projMem\.[^']+)'\s*:/g)].map(m => m[1]);
  assert.ok(pmKeys.length >= 25, 'expected projMem keys in project-memory.js');
  const localesDir = path.join(__dirname, 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter(f => f.endsWith('.json'));
  assert.equal(localeFiles.length, 17);
  for (const file of localeFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    for (const key of [...requiredNewKeys, ...pmKeys]) {
      assert.equal(typeof data[key], 'string', `${file} missing ${key}`);
      assert.ok(data[key].trim().length > 0, `${file} empty ${key}`);
    }
  }
  const arData = JSON.parse(fs.readFileSync(path.join(localesDir, 'ar.json'), 'utf8'));
  assert.notEqual(arData['convDetails.remoteControl'], 'Remote Control');
  assert.notEqual(arData['convDetails.catSkills'], 'Skills');
  assert.notEqual(arData['convDetails.remoteCloud'].toLowerCase(), 'cloud');
});

test('compact overview and conversation details both fetch sessionTimeline when missing or lacking contextFromDb', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/main.js'), 'utf8');
  const syncStart = mainSrc.indexOf('function syncCompactRightPaneAndTopbar(');
  assert.ok(syncStart >= 0);
  const syncSlice = mainSrc.slice(syncStart, syncStart + 2500);
  assert.ok(syncSlice.includes('fetchSessionTimeline'), 'syncCompactRightPaneAndTopbar should fetch sessionTimeline when current session lacks contextFromDb');

  const refreshStart = mainSrc.indexOf('refreshContext(sid)');
  assert.ok(refreshStart >= 0);
  const refreshSlice = mainSrc.slice(refreshStart, refreshStart + 600);
  assert.ok(refreshSlice.includes('contextFromDb'), 'conversationDetails.refreshContext should refetch when matched sessionTimeline lacks contextFromDb');
});

test('real i18n-runtime zh-CN does not re-translate conversation details or project memory in en/ja/ar while still translating native UI, and live language switch updates open drawer', t => {
  const browser = [
    process.env.AG_CM_TEST_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find(p => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-drawer-i18n-isolation-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3 }));

  const zhDict = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n/zh-CN.json'), 'utf8'));
  const i18nRuntimeSrc = fs.readFileSync(path.join(__dirname, 'i18n/i18n-runtime.js'), 'utf8');
  const pmSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/project-memory.js'), 'utf8');
  const jaDict = JSON.parse(fs.readFileSync(path.join(__dirname, 'src/renderer/locales/ja.json'), 'utf8'));
  const arDict = JSON.parse(fs.readFileSync(path.join(__dirname, 'src/renderer/locales/ar.json'), 'utf8'));

  const pickDict = (src, prefix) => {
    const out = {};
    for (const [k, v] of Object.entries(src)) {
      if (k.startsWith(prefix)) out[k] = v;
    }
    return out;
  };
  const dicts = {
    ja: { ...pickDict(jaDict, 'convDetails.'), ...pickDict(jaDict, 'projMem.') },
    ar: { ...pickDict(arDict, 'convDetails.'), ...pickDict(arDict, 'projMem.') }
  };

  const html = [
    '<div id="native-panel">',
    '  <span id="native-settings">Settings</span>',
    '  <span id="native-env">Environment</span>',
    '  <span id="native-plugins">Plugins</span>',
    '  <span id="native-connectors">Connectors</span>',
    '</div>',
    '<div class="agy-sheet" style="display:flex;width:960px;height:420px">',
    '  <div data-testid="aux-pane-split" style="display:flex;flex:1">',
    '    <div data-pane-id="pane-a" data-cascade-id="sid-a">',
    '      <div data-testid="pane-titlebar-toolbar">',
    '        <button id="moreA" data-testid="titlebar-more-actions" aria-expanded="false">More</button>',
    '      </div>',
    '    </div>',
    '  </div>',
    '</div>',
    '<section id="agent-permissions"><div class="agy-card"><h3 id="native-perm-heading">Settings</h3></div></section>'
  ].join('');

  const driver = async function (LOCALE_DICTS) {
    window.addEventListener('error', e => { window.driverError = e.message; });
    const q = s => document.querySelector(s);
    const assert = (v, k) => { if (!v) throw Error(k); };
    const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));

    let currentLang = 'en';
    const tr = (key) => {
      if (currentLang === 'en') {
        return CONVERSATION_DETAILS_FALLBACK_COPY[key] || PROJECT_MEMORY_FALLBACK_COPY[key] || key;
      }
      return LOCALE_DICTS[currentLang]?.[key] || CONVERSATION_DETAILS_FALLBACK_COPY[key] || PROJECT_MEMORY_FALLBACK_COPY[key] || key;
    };

    const detailsCtrl = createConversationDetails({
      language: () => currentLang,
      t: tr,
      conversation: () => 'sid-a',
      context: () => ({
        used: 12000,
        limit: 100000,
        threshold: 85,
        automatic: false,
        canCompact: true,
        groups: [
          { label: 'Messages', tokens: 6000 },
          { label: 'System prompt', tokens: 3000 },
          { label: 'System tools', tokens: 2000 },
          { label: 'MCP tools (deferred)', tokens: 1000 }
        ]
      }),
      setThreshold: async () => ({ ok: true }),
      compact: async () => true,
      openSettings() {},
      environment: () => ({ path: 'D:/demo/repo', remote: false }),
      outputs: () => ['D:/demo/repo/out.md'],
      connectors: async () => ({ ok: true, connectors: [] })
    });

    const memoryCtrl = createProjectMemory({
      language: () => currentLang,
      dateLocale: () => currentLang === 'ja' ? 'ja-JP' : (currentLang === 'ar' ? 'ar' : 'en-US'),
      t: tr,
      isPluginMode: () => true,
      conversation: () => 'sid-a',
      openSettings() {},
      request: async () => ({
        ok: true,
        enabled: false,
        project: 'demo-repo',
        workspacePath: 'D:/demo/repo',
        notes: []
      })
    });

    // Trigger opening conversation details drawer while zh-CN client localization is active.
    q('#moreA').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    q('#moreA').click();
    await tick(120);
    window.__AGY_RUN_FULL_SCAN__?.();
    await tick(80);

    const drawer = q('aside.ag-ws-drawer');
    assert(drawer, 'drawer mounted');
    assert(drawer.getAttribute('data-ag-plugin-i18n') === 'true', 'drawer must have data-ag-plugin-i18n');
    assert(!drawer.hasAttribute('data-ag-ws-owned'), 'drawer must not use data-ag-ws-owned');

    // Hover inside drawer to ensure pointerenter i18n hook skips plugin subtree.
    drawer.querySelector('h3')?.dispatchEvent(new Event('pointerenter', { bubbles: false }));
    await tick(60);

    const drawerTextEn = drawer.textContent;
    for (const expected of [
      'Conversation details', 'Environment', 'Project memory', 'Remote Control',
      'Context', 'System prompt', 'System tools', 'Messages', 'Available space',
      'Auto', 'Compact chat', 'Plugins', 'Connectors', 'No connectors configured'
    ]) {
      assert(drawerTextEn.includes(expected), 'English drawer missing: ' + expected + ' | got: ' + drawerTextEn);
    }
    assert(!/[\u4e00-\u9fff]/.test(drawerTextEn), 'English drawer was re-translated into Chinese: ' + drawerTextEn);

    // Settings section injected into #agent-permissions must mark only plugin section, not host container.
    const memSetting = q('#ag-ws-memory-setting');
    assert(memSetting, 'memory setting section mounted');
    assert(memSetting.getAttribute('data-ag-plugin-i18n') === 'true', 'memory setting must be marked');
    assert(!q('#agent-permissions').hasAttribute('data-ag-plugin-i18n'), 'host #agent-permissions must not be marked');
    assert(!q('#agent-permissions .agy-card').hasAttribute('data-ag-plugin-i18n'), 'host .agy-card must not be marked');
    assert(memSetting.textContent.includes('Project memory') && !/[\u4e00-\u9fff]/.test(memSetting.textContent), 'memory setting stayed English: ' + memSetting.textContent);

    // Native host UI outside plugin subtrees must still translate to Chinese.
    assert(q('#native-settings').textContent === '设置', 'native Settings -> 设置, got: ' + q('#native-settings').textContent);
    assert(q('#native-env').textContent === '环境', 'native Environment -> 环境, got: ' + q('#native-env').textContent);
    assert(q('#native-plugins').textContent === '插件', 'native Plugins -> 插件, got: ' + q('#native-plugins').textContent);
    assert(q('#native-connectors').textContent === '连接器', 'native Connectors -> 连接器, got: ' + q('#native-connectors').textContent);
    assert(q('#native-perm-heading').textContent === '设置', 'native heading inside #agent-permissions -> 设置, got: ' + q('#native-perm-heading').textContent);

    // Open project memory modal and verify English isolation.
    const memBtn = [...drawer.querySelectorAll('button')].find(b => b.textContent.includes('Project memory'));
    assert(memBtn, 'project memory trigger in drawer');
    memBtn.click();
    await tick(120);
    window.__AGY_RUN_FULL_SCAN__?.();
    await tick(60);
    const dlg = q('dialog.ag-ws-memory');
    assert(dlg, 'memory dialog mounted');
    assert(dlg.getAttribute('data-ag-plugin-i18n') === 'true', 'memory dialog must have data-ag-plugin-i18n');
    assert(!dlg.hasAttribute('data-ag-ws-owned'), 'memory dialog must not use data-ag-ws-owned');
    assert(dlg.textContent.includes('Project memory') && dlg.textContent.includes('Enable project memory'), 'memory dialog stayed English: ' + dlg.textContent);
    assert(!/[\u4e00-\u9fff]/.test(dlg.textContent), 'memory dialog was re-translated into Chinese: ' + dlg.textContent);

    // Close modal, re-open drawer, and live-switch language: en -> ja -> ar -> en.
    dlg.querySelector('header button').click();
    await tick(40);
    q('#moreA').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    q('#moreA').click();
    await tick(100);

    currentLang = 'ja';
    detailsCtrl.setLang?.('ja');
    memoryCtrl.setLang?.('ja');
    await tick(100);
    window.__AGY_RUN_FULL_SCAN__?.();
    await tick(60);
    const jaText = q('aside.ag-ws-drawer').textContent;
    assert(jaText.includes(LOCALE_DICTS.ja['convDetails.title']), 'Japanese title missing: ' + jaText);
    assert(jaText.includes(LOCALE_DICTS.ja['convDetails.envHeading']), 'Japanese envHeading missing: ' + jaText);
    assert(jaText.includes(LOCALE_DICTS.ja['projMem.title']), 'Japanese projMem title missing: ' + jaText);
    assert(!jaText.includes('Conversation details') && !jaText.includes('Compact chat'), 'stale English left after ja switch: ' + jaText);

    currentLang = 'ar';
    detailsCtrl.setLang?.('ar');
    memoryCtrl.setLang?.('ar');
    await tick(100);
    window.__AGY_RUN_FULL_SCAN__?.();
    await tick(60);
    const arDrawer = q('aside.ag-ws-drawer');
    const arText = arDrawer.textContent;
    assert(arText.includes(LOCALE_DICTS.ar['convDetails.title']), 'Arabic title missing: ' + arText);
    assert(arText.includes(LOCALE_DICTS.ar['convDetails.contextHeading']), 'Arabic contextHeading missing: ' + arText);
    assert(arText.includes(LOCALE_DICTS.ar['projMem.title']), 'Arabic projMem title missing: ' + arText);
    assert(!arText.includes(LOCALE_DICTS.ja['convDetails.title']), 'stale Japanese left after ar switch: ' + arText);

    currentLang = 'en';
    detailsCtrl.setLang?.('en');
    memoryCtrl.setLang?.('en');
    await tick(100);
    window.__AGY_RUN_FULL_SCAN__?.();
    await tick(60);
    const backEnText = q('aside.ag-ws-drawer').textContent;
    assert(backEnText.includes('Conversation details') && backEnText.includes('Compact chat') && !/[\u4e00-\u9fff]/.test(backEnText), 'back to English failed: ' + backEnText);

    detailsCtrl.dispose();
    memoryCtrl.dispose();
  };

  const file = path.join(tmp, 'i18n-isolation.html');
  const markFn = [
    'const AG_PLUGIN_I18N_SKIP_CLASS = "ag-i18n-skip-editor-instance";',
    'function markPluginOwnedNode(el) {',
    '  if (!el || el.nodeType !== 1) return el;',
    '  el.setAttribute("data-ag-plugin-i18n", "true");',
    '  el.classList && el.classList.add(AG_PLUGIN_I18N_SKIP_CLASS);',
    '  return el;',
    '}',
    'globalThis.__AG_MARK_PLUGIN_NODE__ = markPluginOwnedNode;'
  ].join('\n');

  fs.writeFileSync(
    file,
    [
      '<!doctype html><html><body>',
      html,
      '<script>',
      'window.__AGY_I18N_DATA__ = ' + JSON.stringify(zhDict) + ';',
      'window.__AGY_I18N_CONFIG__ = { enabled: true, language: "zh-CN", brandTitle: "english" };',
      '</script>',
      '<script>' + i18nRuntimeSrc + '</script>',
      '<script>' + markFn + '\n' + ui + '\n' + pmSrc + '</script>',
      '<script>;(' + driver.toString() + ')(' + JSON.stringify(dicts) + ').then(()=>document.body.textContent="I18N_ISOLATION_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>',
      '</body></html>'
    ].join('\n'),
    'utf8'
  );

  const run = spawnSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      '--user-data-dir=' + path.join(tmp, 'profile'),
      '--virtual-time-budget=6000',
      '--dump-dom',
      require('node:url').pathToFileURL(file).href
    ],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 4e6 }
  );
  assert.match(run.stdout || '', /<body>I18N_ISOLATION_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-1200));
});
