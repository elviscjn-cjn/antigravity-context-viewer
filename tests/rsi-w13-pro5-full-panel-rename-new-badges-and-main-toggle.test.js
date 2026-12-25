'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { buildRenderer } = require('../scripts/build-renderer');
const { validateAllLocales } = require('../scripts/check-locales');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');
const settingsUi = require('../src/renderer/context-settings-ui.js');
const auxQsMod = require('../src/renderer/aux-quick-switch.js');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

let cachedBundle = null;
function getTempRendererBundleCode() {
  if (!cachedBundle) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rsi-w13-pro5-'));
    const targetFile = path.join(tmpDir, 'meter-renderer.test.js');
    buildRenderer({ targetFile });
    cachedBundle = {
      tmpDir,
      code: fs.readFileSync(targetFile, 'utf8')
    };
  }
  return cachedBundle.code;
}

after(() => {
  if (cachedBundle?.tmpDir) {
    try { fs.rmSync(cachedBundle.tmpDir, { recursive: true, force: true }); } catch { }
    cachedBundle = null;
  }
});

function buildHarnessHtml(cid) {
  return `<!doctype html>
<html lang="zh-CN" class="dark" data-theme="dark">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden;
    background: #141417; color: #ececef; font-family: system-ui, -apple-system, sans-serif;
  }
  .shell { display: flex; width: 1280px; height: 800px; }
  nav[role="navigation"] {
    width: 240px; flex: 0 0 240px; height: 100%;
    background: #18181c; border-right: 1px solid rgba(255,255,255,0.08); padding: 12px;
  }
  .main-col {
    width: 900px; flex: 0 0 900px; height: 100%;
    display: flex; flex-direction: column; position: relative; min-width: 0;
  }
  .titlebar {
    height: 42px; flex: 0 0 42px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 16px; border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  [data-testid="conversation-view"] {
    flex: 1 1 auto; position: relative; overflow-y: auto; overflow-x: hidden;
  }
  #conv-messages { padding: 16px 24px 1800px; }
</style>
</head>
<body>
  <div class="shell agy-shell">
    <nav role="navigation">
      <div class="left-nav-item active" data-session-id="${cid}" id="nav-sess-main">Full Panel Rename Session</div>
    </nav>
    <div class="main-col" id="main-col">
      <div class="titlebar @container/titlebar" data-testid="conversation-header" id="conv-header">
        <span data-testid="breadcrumb-segment">Workspace / Full Panel Rename Session</span>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}" id="conv-view">
        <div id="conv-messages">
          <h1>Full Panel Test Session</h1>
          <p>Conversation body content.</p>
        </div>
      </div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'w13-pro5-token' };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.39', backendSource: 'electron-ipc' }),
      getSettings: async () => ({
        ok: true,
        displayMode: 'full',
        panelDockMode: 'popover',
        sessionFourViewsEnabled: true,
        timelineMagneticSnapEnabled: true,
        secondClickToggleDismissEnabled: true,
        uiPreferences: {
          panelLanguage: 'zh-CN',
          displayMode: 'full',
          panelDockMode: 'popover',
          sessionFourViewsEnabled: true,
          timelineMagneticSnapEnabled: true,
          secondClickToggleDismissEnabled: true,
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true
        }
      }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({
        ok: true,
        data: {
          found: true,
          route: '${cid}',
          cascadeId: '${cid}',
          title: 'Full Panel Rename Session',
          model: 'gemini-4-neon-high',
          modelLabel: 'Gemini 4 Neon (High)',
          usedTokens: 48000,
          contextUsed: 48000,
          contextLimit: 200000,
          budgetTokens: 200000,
          latest: { used: 48000, actual: 48000, budget: 200000, percent: 24 },
          turns: [
            {
              turnIndex: 1,
              inputTokens: 18000,
              outputTokens: 1200,
              cacheReadTokens: 8000,
              durationSec: 1.9,
              ttftSec: 0.4,
              userSummary: 'First prompt',
              calls: [
                {
                  callId: 'r1',
                  stepIndex: 1,
                  turnIndex: 1,
                  status: 'completed',
                  model: 'gemini-4-neon-high',
                  inputTokens: 18000,
                  outputTokens: 1200,
                  cacheReadTokens: 8000,
                  contextWindowTokens: 19200,
                  durationSec: 1.9,
                  ttftSec: 0.4,
                  timestamp: Date.now() - 20000
                }
              ]
            },
            {
              turnIndex: 2,
              inputTokens: 24000,
              outputTokens: 900,
              cacheReadTokens: 12000,
              durationSec: 2.1,
              ttftSec: 0.5,
              userSummary: 'Second prompt',
              calls: [
                {
                  callId: 'r2',
                  stepIndex: 2,
                  turnIndex: 2,
                  status: 'completed',
                  model: 'gemini-4-neon-high',
                  inputTokens: 24000,
                  outputTokens: 900,
                  cacheReadTokens: 12000,
                  contextWindowTokens: 48000,
                  durationSec: 2.1,
                  ttftSec: 0.5,
                  timestamp: Date.now() - 5000
                }
              ]
            }
          ],
          steps: 6,
          fileActivities: [
            {
              path: 'src/renderer/main.js',
              basename: 'main.js',
              readCount: 2,
              writeCount: 1,
              searchCount: 0,
              totalCount: 3,
              addedLines: 12,
              removedLines: 2,
              turnNumbers: [1, 2],
              lastStepIndex: 2,
              operations: [
                { stepIndex: 1, kind: 'read', toolName: 'read_file' },
                { stepIndex: 2, kind: 'write', toolName: 'edit_file' }
              ]
            }
          ],
          commandExecutions: [
            {
              id: 'cmd-1',
              command: 'npm test',
              program: 'npm',
              status: 'failed',
              exitCode: 1,
              durationSec: 3.2,
              isSlow: true,
              isBackground: false,
              outputPreview: 'AssertionError: sample output line'
            }
          ],
          commandSummary: {
            totalCount: 1,
            failedCount: 1,
            slowCount: 1,
            backgroundCount: 0,
            topPrograms: [{ program: 'npm', count: 1 }]
          },
          requests: [
            { callId: 'r1', stepIndex: 1, turnIndex: 1, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 18000, outputTokens: 1200, cacheReadTokens: 8000, contextTokens: 19200, durationSec: 1.9, ttftSec: 0.4, timestamp: Date.now() - 20000 },
            { callId: 'r2', stepIndex: 2, turnIndex: 2, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 24000, outputTokens: 900, cacheReadTokens: 12000, contextTokens: 48000, durationSec: 2.1, ttftSec: 0.5, timestamp: Date.now() - 5000 }
          ]
        }
      }),
      getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
      getQuota: async () => ({ ok: true, snapshot: null })
    };
    history.replaceState(null, '', '/c/${cid}');
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function withChromiumHarness(fn) {
  const browserInfo = findBrowserExecutable();
  const browserExe = typeof browserInfo === 'string' ? browserInfo : browserInfo?.path;
  assert.ok(browserExe, 'Chromium/Chrome/Edge executable is required');

  const bundleCode = getTempRendererBundleCode();
  const cid = 'a13f0005-a13f-4a13-8a13-a13f00000005';
  const html = buildHarnessHtml(cid);
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13-pro5-chrome-'));
  let proc = null;
  let cdp = null;

  try {
    proc = spawn(browserExe, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,800',
      `http://127.0.0.1:${port}/c/${cid}`
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('DevTools endpoint timeout')), 15000);
      timer.unref?.();
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited early with code ${code}`));
      });
    });

    const parsedWs = new URL(wsUrl);
    let pageWsUrl = null;
    for (let i = 0; i < 40; i++) {
      const listResp = await fetch(`http://127.0.0.1:${parsedWs.port}/json/list`);
      const targets = await listResp.json();
      const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      if (pageTarget) {
        pageWsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
      await delay(100);
    }
    assert.ok(pageWsUrl, 'Failed to discover Chromium page target');

    cdp = new CdpClient(pageWsUrl);
    await cdp.connect();
    await waitForPageReady(
      cdp,
      'Boolean(window.__AGContextMeter && typeof window.__AGContextMeter.setSessionFourViewsEnabled === "function")',
      15000
    );
    await cdp.evaluate('window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false })');
    await waitForPageReady(
      cdp,
      'Boolean(document.querySelector("#ag-om-session-tabs .om-st-tablist"))',
      10000
    );
    await delay(200);
    return await fn({ cdp, cid });
  } finally {
    try { cdp?.close(); } catch { }
    try { proc?.kill(); } catch { }
    await new Promise((r) => server.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('1. 32 国语言全仓改名「完整面板」与零缺失/零违规校验', () => {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  assert.ok(!i18nSrc.includes('完整工作台'), 'i18n.js 不得残留 完整工作台');
  assert.ok(!i18nSrc.includes('Full Studio'), 'i18n.js 不得残留 Full Studio');
  assert.ok(i18nSrc.includes("'deck.studio': { 'zh-CN': '完整面板', 'zh-TW': '完整面板', en: 'Full Panel' }"));

  const bannedSuffixRe = new RegExp('Pro' + '\\s+' + 'Max', 'i');
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(!settingsSrc.includes('完整工作台'), 'context-settings-ui.js 不得残留 完整工作台');
  assert.ok(!settingsSrc.includes('Full Studio'), 'context-settings-ui.js 不得残留 Full Studio');
  assert.ok(!bannedSuffixRe.test(settingsSrc), 'context-settings-ui.js 不得包含禁用营销后缀');

  const expectedDeckStudio = {
    ar: 'اللوحة الكاملة',
    de: 'Vollständiges Panel',
    es: 'Panel completo',
    fr: 'Panneau complet',
    hi: 'पूर्ण पैनल',
    id: 'Panel lengkap',
    it: 'Pannello completo',
    ja: '全体パネル',
    ko: '전체 패널',
    'nb-NO': 'Fullt panel',
    nl: 'Volledig paneel',
    pl: 'Pełny panel',
    'pt-BR': 'Painel completo',
    ru: 'Полная панель',
    th: 'แผงแบบเต็ม',
    tr: 'Tam panel',
    uk: 'Повна панель',
    vi: 'Toàn bộ bảng'
  };
  const extra29Langs = [
    'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
    'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO',
    'es-419', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv', 'uz'
  ];

  for (const code of extra29Langs) {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'locales', `${code}.json`), 'utf8'));
    const studioVal = data['deck.studio'];
    assert.ok(typeof studioVal === 'string' && studioVal.trim().length > 0, `${code}.json deck.studio 不能为空`);
    assert.notEqual(studioVal, '完整工作台', `${code}.json deck.studio 不得残留 完整工作台`);
    assert.notEqual(studioVal, 'Full Studio', `${code}.json deck.studio 不得残留 Full Studio`);
    assert.ok(!bannedSuffixRe.test(studioVal), `${code}.json deck.studio 不得包含禁用营销后缀`);
    if (code !== 'ja') {
      assert.ok(!/[\u4e00-\u9fff]/.test(studioVal), `${code}.json deck.studio 不得混入汉字: ${studioVal}`);
    }
    if (Object.prototype.hasOwnProperty.call(expectedDeckStudio, code)) {
      assert.equal(studioVal, expectedDeckStudio[code], `${code}.json deck.studio 必须精确为 ${expectedDeckStudio[code]}`);
    }
    for (const k of [
      'settingsExtra.timelineMagneticSnapTitle',
      'settingsExtra.timelineMagneticSnapDesc',
      'settingsExtra.secondClickToggleDismissTitle',
      'settingsExtra.secondClickToggleDismissDesc',
      'settings.timelineMagneticSnap.title',
      'settings.timelineMagneticSnap.desc',
      'settings.secondClickToggleDismiss.title',
      'settings.secondClickToggleDismiss.desc'
    ]) {
      assert.ok(typeof data[k] === 'string' && data[k].trim().length > 0, `${code}.json 缺少 ${k}`);
      assert.ok(!bannedSuffixRe.test(data[k]), `${code}.json[${k}] 不得包含禁用营销后缀`);
    }
  }

  const localeReport = validateAllLocales();
  assert.equal(localeReport.ok, true, `32 国语言包校验必须通过: ${JSON.stringify(localeReport)}`);
  assert.equal(localeReport.totalLanguages, 32, '语言包总数必须精确为 32');

  const strictReport = runStrictI18nAudit();
  assert.equal(strictReport.ok, true, `严格 i18n 审计必须 0 违规: ${JSON.stringify(strictReport)}`);
});

test('2. v1.1.39 新增两项设置开关：动态 New 徽标、极小号 v1.1.39 版本标、搜索索引与事件派发', { timeout: 60000 }, async () => {
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS['ag-ns-row-timeline-magnetic-snap-enabled'], '1.1.39');
  assert.equal(settingsUi.SETTING_SINCE_VERSIONS['ag-ns-row-second-click-toggle-dismiss-enabled'], '1.1.39');

  const searchItems = settingsUi.buildPluginSettingsSearchIndex({ lang: 'zh-CN' });
  const snapSearchItem = searchItems.find((x) => x.targetId === 'ag-ns-row-timeline-magnetic-snap-enabled');
  const secondClickSearchItem = searchItems.find((x) => x.targetId === 'ag-ns-row-second-click-toggle-dismiss-enabled');
  assert.ok(snapSearchItem, '搜索索引必须包含 ag-ns-row-timeline-magnetic-snap-enabled');
  assert.ok(secondClickSearchItem, '搜索索引必须包含 ag-ns-row-second-click-toggle-dismiss-enabled');
  assert.equal(snapSearchItem.label, '会话时间线边界吸附与因果瀑布连线');
  assert.equal(secondClickSearchItem.label, '二次点击原处收起详情与取消选中');

  await withChromiumHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(async () => {
      const mod = window.AGContextSettingsUI;
      const hostBox = document.createElement('div');
      document.body.appendChild(hostBox);
      const root = hostBox.attachShadow({ mode: 'open' });
      const events = [];
      const onPrefChange = (ev) => { events.push(ev.detail); };
      window.addEventListener('ag-timeline-prefs-change', onPrefChange);
      try {
        localStorage.removeItem('ag_timeline_magnetic_snap_enabled');
        localStorage.removeItem('ag_second_click_toggle_dismiss_enabled');
        const styleEl = document.createElement('style');
        styleEl.textContent = mod.buildNativeSettingsPageCss();
        const wrapEl = document.createElement('div');
        wrapEl.innerHTML = mod.buildNativeSettingsPageHtml();
        root.appendChild(styleEl);
        root.appendChild(wrapEl);
        mod.initContextSettingsUI(root, {
          onChange: () => {}
        });
        mod.renderContextSettingsUI(root, {
          lang: 'zh-CN',
          currentVersion: '1.1.39',
          settings: {
            panelLanguage: 'zh-CN',
            showSettingVersionTags: true,
            sessionFourViewsEnabled: true
          }
        });
        const rowFour = root.getElementById('ag-ns-row-session-four-views-enabled');
        const rowSnap = root.getElementById('ag-ns-row-timeline-magnetic-snap-enabled');
        const rowSecond = root.getElementById('ag-ns-row-second-click-toggle-dismiss-enabled');
        const swSnap = root.getElementById('ag-ns-sw-timelineMagneticSnapEnabled');
        const swSecond = root.getElementById('ag-ns-sw-secondClickToggleDismissEnabled');

        const orderOk = rowFour.nextElementSibling === rowSnap && rowSnap.nextElementSibling === rowSecond;
        const defaultChecked = [swSnap.getAttribute('aria-checked'), swSecond.getAttribute('aria-checked')];

        mod.syncSettingVersionBadges(root, { currentVersion: '1.1.39', showVersionTags: true });
        const snapNewAt39 = rowSnap.querySelector('.ag-setting-new-badge')?.textContent || null;
        const snapVerAt39 = rowSnap.querySelector('.ag-setting-ver-tag')?.textContent || null;
        const secondNewAt39 = rowSecond.querySelector('.ag-setting-new-badge')?.textContent || null;
        const secondVerAt39 = rowSecond.querySelector('.ag-setting-ver-tag')?.textContent || null;

        mod.syncSettingVersionBadges(root, { currentVersion: '1.1.40', showVersionTags: true });
        const snapNewAt40 = rowSnap.querySelector('.ag-setting-new-badge')?.textContent || null;
        const snapVerAt40 = rowSnap.querySelector('.ag-setting-ver-tag')?.textContent || null;
        const secondNewAt40 = rowSecond.querySelector('.ag-setting-new-badge')?.textContent || null;
        const secondVerAt40 = rowSecond.querySelector('.ag-setting-ver-tag')?.textContent || null;

        swSnap.click();
        const storedSnapAfterClick = localStorage.getItem('ag_timeline_magnetic_snap_enabled');
        swSecond.click();
        const storedSecondAfterClick = localStorage.getItem('ag_second_click_toggle_dismiss_enabled');

        return {
          orderOk,
          defaultChecked,
          snapNewAt39,
          snapVerAt39,
          secondNewAt39,
          secondVerAt39,
          snapNewAt40,
          snapVerAt40,
          secondNewAt40,
          secondVerAt40,
          storedSnapAfterClick,
          storedSecondAfterClick,
          events
        };
      } finally {
        window.removeEventListener('ag-timeline-prefs-change', onPrefChange);
        hostBox.remove();
      }
    })()`);

    assert.equal(res.orderOk, true, '两项新设置行必须紧随 ag-ns-row-session-four-views-enabled 下方');
    assert.deepEqual(res.defaultChecked, ['true', 'true'], '两项新设置默认必须开启');
    assert.equal(res.snapNewAt39, 'New');
    assert.equal(res.snapVerAt39, 'v1.1.39');
    assert.equal(res.secondNewAt39, 'New');
    assert.equal(res.secondVerAt39, 'v1.1.39');
    assert.equal(res.snapNewAt40, null, '升级至 1.1.40 后 New 徽标必须自动消失');
    assert.equal(res.snapVerAt40, 'v1.1.39', '升级至 1.1.40 后 v1.1.39 版本标必须继续保留');
    assert.equal(res.secondNewAt40, null, '升级至 1.1.40 后 New 徽标必须自动消失');
    assert.equal(res.secondVerAt40, 'v1.1.39', '升级至 1.1.40 后 v1.1.39 版本标必须继续保留');
    assert.equal(res.storedSnapAfterClick, 'false');
    assert.equal(res.storedSecondAfterClick, 'false');
    assert.ok(res.events.length >= 2, '切换两项设置应派发 ag-timeline-prefs-change 事件');
    assert.equal(res.events[0].timelineMagneticSnapEnabled, false);
    assert.equal(res.events[1].secondClickToggleDismissEnabled, false);
  });
});

test('3. 真实 Chromium E2E：顶栏药丸二次点击原处切回对话并恢复滚动、开关关闭时不回退、inspectCall/筛选器/审计行与辅助栏标签二次点击 Toggle', { timeout: 60000 }, async () => {
  await withChromiumHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(async () => {
      const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const api = window.__AGContextMeter;
      const bar = document.getElementById('ag-om-session-tabs');
      const convView = document.getElementById('conv-view');
      const studioBtn = bar.querySelector('[data-om-tab="studio"]');
      const traceBtn = bar.querySelector('[data-om-tab="trace"]');
      const collabBtn = bar.querySelector('[data-om-tab="collab"]');

      const zhStudioLabel = (studioBtn.textContent || '').trim();
      api.setPanelLanguage('en');
      await tick(120);
      const enStudioLabel = (studioBtn.textContent || '').trim();
      api.setPanelLanguage('zh-CN');
      await tick(120);

      api.setSecondClickToggleDismissEnabled(true, { persist: false });
      convView.scrollTop = 420;
      const scrollBefore = convView.scrollTop;

      traceBtn.click();
      await tick(120);
      const afterTrace1 = api.getSessionFourViewsState().activeTab;
      convView.scrollTop = 0;
      traceBtn.click();
      await tick(140);
      const afterTrace2 = api.getSessionFourViewsState().activeTab;
      const scrollRestoredAfterTrace = convView.scrollTop;

      convView.scrollTop = 360;
      studioBtn.click();
      await tick(240);
      const afterStudio1 = api.getSessionFourViewsState().activeTab;
      convView.scrollTop = 0;
      studioBtn.click();
      await tick(180);
      const afterStudio2 = api.getSessionFourViewsState().activeTab;
      const scrollRestoredAfterStudio = convView.scrollTop;

      collabBtn.click();
      await tick(120);
      const afterCollab1 = api.getSessionFourViewsState().activeTab;
      collabBtn.click();
      await tick(120);
      const afterCollab2 = api.getSessionFourViewsState().activeTab;

      api.setSecondClickToggleDismissEnabled(false, { persist: false });
      traceBtn.click();
      await tick(120);
      traceBtn.click();
      await tick(120);
      const afterTraceDisabledSecondClick = api.getSessionFourViewsState().activeTab;
      api.setSecondClickToggleDismissEnabled(true, { persist: false });
      api.switchSessionViewTab('studio');
      await tick(260);
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const callRow = sr?.querySelector('.timeline-call-row');
      let callPinned1 = null;
      let callDetail1 = null;
      let callPinned2 = null;
      let callDetail2 = null;
      if (callRow) {
        callRow.click();
        await tick(80);
        const st1 = api.getLatestCallCardStateForTest?.();
        callPinned1 = st1?.pinnedCallId || null;
        callDetail1 = Boolean(st1?.latestDetailOpen);
        const callRow2 = sr.querySelector('.timeline-call-row');
        callRow2?.click();
        await tick(80);
        const st2 = api.getLatestCallCardStateForTest?.();
        callPinned2 = st2?.pinnedCallId || null;
        callDetail2 = Boolean(st2?.latestDetailOpen);
      }

      api.switchSessionViewTab('chat');
      await tick(120);

      return {
        zhStudioLabel,
        enStudioLabel,
        scrollBefore,
        afterTrace1,
        afterTrace2,
        scrollRestoredAfterTrace,
        afterStudio1,
        afterStudio2,
        scrollRestoredAfterStudio,
        afterCollab1,
        afterCollab2,
        afterTraceDisabledSecondClick,
        hasCallRow: Boolean(callRow),
        callPinned1,
        callDetail1,
        callPinned2,
        callDetail2
      };
    })()`);

    assert.equal(res.zhStudioLabel, '完整面板');
    assert.equal(res.enStudioLabel, 'Full Panel');
    assert.equal(res.afterTrace1, 'trace');
    assert.equal(res.afterTrace2, 'chat');
    assert.ok(res.scrollRestoredAfterTrace >= 400, `二次点击时间线回对话必须恢复滚动快照，实测 ${res.scrollRestoredAfterTrace}`);
    assert.equal(res.afterStudio1, 'studio');
    assert.equal(res.afterStudio2, 'chat');
    assert.ok(res.scrollRestoredAfterStudio >= 340, `二次点击完整面板回对话必须恢复滚动快照，实测 ${res.scrollRestoredAfterStudio}`);
    assert.equal(res.afterCollab1, 'collab');
    assert.equal(res.afterCollab2, 'chat');
    assert.equal(res.afterTraceDisabledSecondClick, 'trace', '关闭二次点击收起开关后，二次点击同一视图不应自动退回 chat');
    if (res.hasCallRow) {
      assert.ok(res.callPinned1, '首次点击调用记录应固定展开');
      assert.equal(res.callDetail1, true);
      assert.equal(res.callPinned2, null, '二次点击同一调用记录应取消固定并收起详情');
      assert.equal(res.callDetail2, false);
    }
  });
});

test('4. audit-widgets.js 与 aux-quick-switch.js 二次点击原处 Toggle 与键盘/划选边界回归', () => {
  const auditCode = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'audit-widgets.js'), 'utf8');

  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.className = '';
      this.textContent = '';
      this.style = {};
      this.hidden = false;
      this.value = '';
      this.scrollTop = 0;
      this.listeners = new Map();
      this.classList = {
        toggle: (cls, force) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          const on = force === undefined ? !set.has(cls) : Boolean(force);
          if (on) set.add(cls); else set.delete(cls);
          this.className = Array.from(set).join(' ');
        },
        contains: (cls) => this.className.split(/\s+/).includes(cls)
      };
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    replaceChildren(...nodes) { this.children = []; for (const n of nodes) this.appendChild(n); }
    after(node) {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      node.parentElement = this.parentElement;
      this.parentElement.children.splice(idx + 1, 0, node);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((x) => x !== fn));
    }
    dispatch(type, ev = {}) {
      const payload = { target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of (this.listeners.get(type) || [])) fn(payload);
    }
    matches(sel) {
      for (const part of String(sel).split(',').map((s) => s.trim())) {
        if (!part) continue;
        if (part.startsWith('.')) {
          if (this.className.split(/\s+/).includes(part.slice(1))) return true;
        } else if (part.startsWith('[')) {
          const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) {
            const val = this.getAttribute(m[1]);
            if (m[2] === undefined ? val !== null : val === m[2]) return true;
          }
        } else if (this.tagName.toLowerCase() === part.toLowerCase()) {
          return true;
        }
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const els = new Map();
  const makeEl = (id, tag = 'div') => { const n = new FakeEl(tag); n.id = id; els.set(id, n); return n; };
  const radarFilters = makeEl('ctx-file-radar-filters');
  for (const op of ['all', 'read', 'write']) {
    const b = new FakeEl('button');
    b.setAttribute('data-radar-op', op);
    radarFilters.appendChild(b);
  }
  const cmdFilters = makeEl('ctx-cmd-audit-filters');
  for (const f of ['all', 'failed', 'slow']) {
    const b = new FakeEl('button');
    b.setAttribute('data-cmd-filter', f);
    cmdFilters.appendChild(b);
  }
  makeEl('ctx-file-radar-count');
  const radarList = makeEl('ctx-file-radar-list');
  makeEl('ctx-cmd-audit-count');
  makeEl('ctx-cmd-audit-stats');
  makeEl('ctx-cmd-audit-programs');
  makeEl('btn-cmd-prog-clear', 'button');
  const cmdList = makeEl('ctx-cmd-audit-list');

  const tl = {
    fileActivities: [
      {
        path: 'src/renderer/main.js',
        basename: 'main.js',
        readCount: 2,
        writeCount: 1,
        searchCount: 0,
        totalCount: 3,
        addedLines: 8,
        removedLines: 1,
        operations: [{ stepIndex: 3, kind: 'write', toolName: 'edit_file' }]
      }
    ],
    commandExecutions: [
      {
        id: 'c1',
        command: 'node --test',
        program: 'node',
        status: 'failed',
        exitCode: 1,
        durationSec: 1.5,
        isSlow: false,
        isBackground: false,
        outputPreview: 'line 1\nline 2'
      }
    ],
    commandSummary: { totalCount: 1, failedCount: 1, slowCount: 0, backgroundCount: 0, topPrograms: [{ program: 'node', count: 1 }] }
  };

  let selectionText = '';
  const storageMap = new Map();
  const state = {
    sessionTimeline: tl,
    radarOpFilter: 'all',
    radarSearchQuery: '',
    radarExpandedPath: null,
    cmdAuditFilter: 'all',
    cmdAuditQuery: '',
    cmdAuditProgramFilter: null,
    cmdAuditExpandedId: null
  };

  const sandbox = {
    state,
    currentPanelLanguage: 'zh-CN',
    el: (id) => els.get(id) || null,
    t: (k) => k,
    short: (v) => String(v),
    jumpToStepOrTurn: () => {},
    resolveTrendTimelineSource: () => tl,
    document: { createElement: (tag) => new FakeEl(tag) },
    window: { getSelection: () => ({ toString: () => selectionText }) },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(auditCode, sandbox);
  sandbox.initAuditWidgetsControls();
  sandbox.renderFileRadarWidget(tl);
  sandbox.renderCommandAuditWidget(tl);

  const readBtn = radarFilters.querySelector('[data-radar-op="read"]');
  radarFilters.dispatch('click', { target: readBtn });
  assert.equal(state.radarOpFilter, 'read');
  radarFilters.dispatch('click', { target: readBtn });
  assert.equal(state.radarOpFilter, 'all', 'radarOpFilter 非 all 胶囊二次点击必须退回 all');

  const failedBtn = cmdFilters.querySelector('[data-cmd-filter="failed"]');
  cmdFilters.dispatch('click', { target: failedBtn });
  assert.equal(state.cmdAuditFilter, 'failed');
  cmdFilters.dispatch('click', { target: failedBtn });
  assert.equal(state.cmdAuditFilter, 'all', 'cmdAuditFilter 非 all 胶囊二次点击必须退回 all');

  let radarRow = radarList.querySelector('.ctx-radar-row');
  assert.equal(radarRow.getAttribute('tabindex'), '0');
  assert.equal(radarRow.getAttribute('role'), 'button');
  assert.equal(radarRow.getAttribute('aria-expanded'), 'false');
  radarRow.dispatch('keydown', { key: 'Enter' });
  assert.equal(state.radarExpandedPath, 'src/renderer/main.js');
  radarRow = radarList.querySelector('.ctx-radar-row');
  assert.equal(radarRow.getAttribute('aria-expanded'), 'true');
  const jumpBtn = radarRow.querySelector('.ctx-mini-link-btn');
  radarRow.dispatch('click', { target: jumpBtn });
  assert.equal(state.radarExpandedPath, 'src/renderer/main.js', '点击跳转小按钮不得收起当前雷达行');
  radarRow.dispatch('keydown', { key: ' ' });
  assert.equal(state.radarExpandedPath, null, 'Space 键应 Toggle 收起当前雷达行');

  let cmdRow = cmdList.querySelector('.ctx-cmd-row');
  assert.equal(cmdRow.getAttribute('tabindex'), '0');
  assert.equal(cmdRow.getAttribute('role'), 'button');
  assert.equal(cmdRow.getAttribute('aria-expanded'), 'false');
  cmdRow.dispatch('keydown', { key: 'Enter' });
  assert.equal(state.cmdAuditExpandedId, 'c1');
  cmdRow = cmdList.querySelector('.ctx-cmd-row');
  assert.equal(cmdRow.getAttribute('aria-expanded'), 'true');
  const preEl = cmdRow.querySelector('pre');
  cmdRow.dispatch('click', { target: preEl });
  assert.equal(state.cmdAuditExpandedId, 'c1', '点击 <pre> 代码块不得收起命令输出');
  selectionText = 'selected output';
  cmdRow.dispatch('click', { target: cmdRow });
  assert.equal(state.cmdAuditExpandedId, 'c1', '存在划选文本时点击不得收起命令输出');
  selectionText = '';
  cmdRow.dispatch('keydown', { key: ' ' });
  assert.equal(state.cmdAuditExpandedId, null, '无划选时 Space 键应 Toggle 收起命令输出');

  const auxStore = new Map();
  const fakeDoc = {
    defaultView: {
      localStorage: {
        getItem: (k) => (auxStore.has(k) ? auxStore.get(k) : null),
        setItem: (k, v) => auxStore.set(k, String(v))
      }
    },
    head: new FakeEl('head'),
    body: new FakeEl('body'),
    getElementById: () => null,
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const auxRoot = new FakeEl('div');
  const strip = new FakeEl('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  const nativeTab = new FakeEl('button');
  nativeTab.setAttribute('data-tab-id', 'native-browser');
  strip.appendChild(nativeTab);
  const bodyEl = new FakeEl('div');
  bodyEl.setAttribute('data-side-panel-body', 'true');
  const nativePane = new FakeEl('div');
  bodyEl.appendChild(nativePane);
  auxRoot.appendChild(strip);
  auxRoot.appendChild(bodyEl);
  const pluginHost = new FakeEl('div');
  bodyEl.appendChild(pluginHost);

  const auxChanges = [];
  const auxCtrl = auxQsMod.createNativeAuxTabCoexistenceController({
    document: fakeDoc,
    lang: 'zh-CN',
    initialActive: true,
    initialTabOpen: true,
    getPluginHost: () => pluginHost,
    onActiveChange: (isActive, meta) => auxChanges.push({ isActive, reason: meta.reason, tabOpen: meta.tabOpen })
  });
  auxCtrl.sync(auxRoot, pluginHost, { lang: 'zh-CN' });
  const tabBtn = strip.querySelector('[data-ag-aux-native-tab="true"]');
  const closeBtn = strip.querySelector('[data-ag-aux-native-tab-close="true"]');
  assert.ok(tabBtn && closeBtn);

  tabBtn.dispatch('click');
  assert.equal(auxCtrl.getState().active, false, '激活态二次点击辅助栏插件主标签应切回前序宿主原生标签');
  assert.equal(auxCtrl.getState().tabOpen, true, '二次点击 Toggle 不得关闭标签页本身');
  assert.equal(auxChanges[auxChanges.length - 1].reason, 'native-tab-toggle');

  tabBtn.dispatch('click');
  assert.equal(auxCtrl.getState().active, true, '非激活态再次点击插件主标签应重新激活');

  auxStore.set('ag_second_click_toggle_dismiss_enabled', 'false');
  tabBtn.dispatch('click');
  assert.equal(auxCtrl.getState().active, true, '关闭二次点击收起开关后，再次点击插件主标签应保持激活');

  closeBtn.dispatch('click');
  assert.equal(auxCtrl.getState().active, false);
  assert.equal(auxCtrl.getState().tabOpen, false, '右侧独立 closeBtn 关闭行为应保持不变');
  assert.equal(auxChanges[auxChanges.length - 1].reason, 'native-tab-close');
  auxCtrl.destroy();
});
