'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const settingsUi = require('../src/renderer/context-settings-ui');
const insightsMod = require('../src/renderer/insights-and-views');
const { findBrowserExecutable, CdpClient } = require('./host-settings-browser-fixture');

function createMockElement(tagName, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    ownerDocument: doc,
    className: '',
    textContent: '',
    hidden: false,
    type: '',
    style: {},
    children: [],
    parentNode: null,
    setAttribute(name, value) {
      attrs.set(String(name), String(value));
      if (name === 'hidden') this.hidden = true;
    },
    getAttribute(name) {
      return attrs.has(String(name)) ? attrs.get(String(name)) : null;
    },
    hasAttribute(name) {
      return attrs.has(String(name));
    },
    removeAttribute(name) {
      attrs.delete(String(name));
      if (name === 'hidden') this.hidden = false;
    },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      this.children = [];
      for (const node of nodes) this.appendChild(node);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn({ target: this, currentTarget: this });
    },
    querySelectorAll(selector) {
      const out = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (matchesSimpleSelector(child, selector)) out.push(child);
          visit(child);
        }
      };
      visit(this);
      return out;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  };
  return el;
}

function matchesSimpleSelector(el, selector) {
  const sel = String(selector || '').trim();
  if (!sel || !el) return false;
  if (sel.startsWith('.')) {
    const cls = sel.slice(1);
    return String(el.className || '').split(/\s+/).includes(cls);
  }
  const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
  if (attrMatch) {
    const [, attrName, expected] = attrMatch;
    if (!el.hasAttribute(attrName)) return false;
    return expected === undefined ? true : el.getAttribute(attrName) === expected;
  }
  return false;
}

function createMockDoc() {
  const doc = {
    createElement(tag) {
      return createMockElement(tag, doc);
    }
  };
  return doc;
}

function extractCssRuleBlocks(cssText) {
  const stripped = String(cssText || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  const re = /([^{}@]+)\{([^{}]+)\}/g;
  let match;
  while ((match = re.exec(stripped))) {
    blocks.push({
      selectors: match[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean),
      body: match[2]
    });
  }
  return blocks;
}

test('R38-01 静态 CSS 断言：账号页空心黄条与全部带 hidden 属性组件均具备 display: none !important', () => {
  const css = settingsUi.buildNativeSettingsPageCss();
  const blocks = extractCssRuleBlocks(css);
  const hiddenNoneImportantSelectors = new Set();
  for (const block of blocks) {
    if (/display\s*:\s*none\s*!important/i.test(block.body)) {
      for (const sel of block.selectors) hiddenNoneImportantSelectors.add(sel);
    }
  }

  const requiredSelectors = [
    ':host [hidden]',
    '.ag-ac-partial-history-banner[hidden]',
    '.ag-ac-partial-history-banner:empty',
    '.ag-ac-hero-api-value[hidden]',
    '.ag-ac-hero-api-value:empty',
    '.ag-ac-partial-history-badge[hidden]',
    '.ag-ac-partial-history-badge:empty',
    '.ag-ac-mini-tag[hidden]',
    '.ag-ac-restart-bar[hidden]',
    '.ag-ns-btn[hidden]',
    '.ag-ns-note-box[hidden]',
    '.ag-ns-toast[hidden]',
    '.ag-ac-pool-reset[hidden]',
    '.ag-ns-control[hidden]',
    '.ag-ns-dd-menu[hidden]',
    '.ag-setting-ver-tag[hidden]',
    '#ag-ns-root [hidden]',
    '#ag-ac-root [hidden]',
    '#ag-cp-root [hidden]',
    '#ag-cg-root [hidden]',
    '#ag-md-root [hidden]',
    '.ag-ns-page [hidden]',
    '.ag-ns-root [hidden]',
    '.ag-ns-overlay [hidden]',
    '.ag-ns-modal [hidden]',
    '.ag-ns-panel [hidden]',
    '.ag-ac-modal-backdrop [hidden]',
    '.ag-ac-modal-card [hidden]',
    '[data-ag-ns-scope] [hidden]'
  ];

  for (const sel of requiredSelectors) {
    assert.ok(hiddenNoneImportantSelectors.has(sel), `缺少强制隐藏规则: ${sel}`);
  }

  for (const block of blocks) {
    if (!block.selectors.some((s) => s.includes('[hidden]'))) continue;
    const hasHostPseudo = block.selectors.some((s) => s.includes(':host'));
    const hasStandardSelector = block.selectors.some((s) => !s.includes(':host'));
    assert.equal(hasHostPseudo && hasStandardSelector, false, '不得把 :host 与普通选择器混在同一 [hidden] 规则中');
  }

  for (const block of blocks) {
    if (block.selectors.some((s) => /\.(ag-ns-note-box|ag-ns-toast|ag-ac-pool-reset)\[hidden\]/.test(s))) {
      assert.match(block.body, /display\s*:\s*none\s*!important/i);
    }
  }
});

test('R38-01 真实浏览器计算样式断言：Shadow DOM 与 Light DOM 中全部 [hidden] 及空横幅节点 100% display: none 且尺寸归零', async (t) => {
  const browserProbe = findBrowserExecutable();
  if (!browserProbe.path) {
    t.skip('未检测到本机 Chrome/Edge/Chromium，跳过真实浏览器计算样式验证');
    return;
  }

  const cssText = settingsUi.buildNativeSettingsPageCss();
  const accountsHtml = settingsUi.buildHostAccountsPageHtml();
  const settingsHtml = settingsUi.buildNativeSettingsPageHtml();
  const insightsCss = insightsMod.SIDEBAR_INSIGHTS_HOST_CSS;

  const fixtureHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>R38 Hidden & HoverTip Computed Style Check</title>
<style id="light-settings-css">${cssText}</style>
<style id="insights-css">${insightsCss}</style>
</head>
<body>
  <div id="shadow-accounts-host"></div>
  <div id="shadow-settings-host"></div>
  <div id="light-accounts-host">${accountsHtml}</div>
  <div id="light-settings-host">${settingsHtml}</div>
  <div id="extra-hidden-checks" class="ag-ns-page" data-ag-ns-scope="true">
    <span id="probe-badge-hidden" class="ag-ac-partial-history-badge" hidden>Partial</span>
    <span id="probe-badge-empty" class="ag-ac-partial-history-badge"></span>
    <div id="probe-banner-empty-unhidden" class="ag-ac-partial-history-banner"></div>
    <div id="probe-banner-visible" class="ag-ac-partial-history-banner">Partial history warning</div>
    <div id="probe-api-empty-unhidden" class="ag-ac-hero-api-value"></div>
    <div id="probe-api-visible" class="ag-ac-hero-api-value">API Value $12.34</div>
    <div id="probe-inline-flex-hidden" class="ag-ns-note-box" hidden style="display:flex;gap:8px;padding:8px;">Inline Flex Hidden</div>
    <span id="probe-pool-reset-hidden" class="ag-ac-pool-reset" hidden>2h 10m</span>
  </div>
  <div id="ag-ci-hover-tip" hidden aria-hidden="true">Tip</div>
  <script>
    (function () {
      var css = document.getElementById('light-settings-css').textContent;
      var accHost = document.getElementById('shadow-accounts-host');
      var accShadow = accHost.attachShadow({ mode: 'open' });
      accShadow.innerHTML = '<style>' + css + '</style>' + document.getElementById('light-accounts-host').innerHTML;

      var setHost = document.getElementById('shadow-settings-host');
      var setShadow = setHost.attachShadow({ mode: 'open' });
      setShadow.innerHTML = '<style>' + css + '</style>' + document.getElementById('light-settings-host').innerHTML;

      window.__R38_READY__ = true;
    })();
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcv-r38-hidden-test-'));
  const chromeProc = spawn(browserProbe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,820',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 10000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const match = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    assert.ok(targetPage?.webSocketDebuggerUrl);

    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();

    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const ready = await cdp.evaluate('Boolean(window.__R38_READY__)');
      if (ready) break;
      await new Promise((r) => setTimeout(r, 50));
    }

    const report = await cdp.evaluate(`(() => {
      function inspectRoot(root) {
        const hiddenNodes = Array.from(root.querySelectorAll('[hidden]'));
        const leaked = [];
        for (const el of hiddenNodes) {
          const cs = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (cs.display !== 'none' || rect.width !== 0 || rect.height !== 0) {
            leaked.push({
              id: el.id || '',
              cls: el.className || '',
              tag: el.tagName,
              display: cs.display,
              width: rect.width,
              height: rect.height
            });
          }
        }
        return { totalHidden: hiddenNodes.length, leaked };
      }

      const accShadow = document.getElementById('shadow-accounts-host').shadowRoot;
      const setShadow = document.getElementById('shadow-settings-host').shadowRoot;
      const lightAcc = document.getElementById('light-accounts-host');
      const lightSet = document.getElementById('light-settings-host');

      const heroWarnShadow = accShadow.getElementById('ag-ac-hero-partial-history-warn');
      const heroApiShadow = accShadow.getElementById('ag-ac-hero-api-value');
      const cmdHintShadow = accShadow.getElementById('ag-ns-autoswitch-cmd-hint');
      const legacyPromptShadow = setShadow.getElementById('ag-ns-host-guard-legacy-prompt');

      const probeStyle = (id) => {
        const el = document.getElementById(id);
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return { display: cs.display, width: rect.width, height: rect.height };
      };

      const tip = document.getElementById('ag-ci-hover-tip');
      const tipIdleWillChange = getComputedStyle(tip).willChange;
      tip.hidden = false;
      tip.setAttribute('aria-hidden', 'false');
      tip.style.display = 'block';
      tip.classList.add('is-visible');
      const tipVisibleClassWillChange = getComputedStyle(tip).willChange;
      tip.classList.remove('is-visible');
      const tipRemovedClassWillChange = getComputedStyle(tip).willChange;
      tip.setAttribute('data-visible', 'true');
      const tipDataVisibleWillChange = getComputedStyle(tip).willChange;

      return {
        shadowAccounts: inspectRoot(accShadow),
        shadowSettings: inspectRoot(setShadow),
        lightAccounts: inspectRoot(lightAcc),
        lightSettings: inspectRoot(lightSet),
        heroWarnShadow: {
          display: getComputedStyle(heroWarnShadow).display,
          height: heroWarnShadow.getBoundingClientRect().height
        },
        heroApiShadow: {
          display: getComputedStyle(heroApiShadow).display,
          height: heroApiShadow.getBoundingClientRect().height
        },
        cmdHintShadowDisplay: getComputedStyle(cmdHintShadow).display,
        legacyPromptShadowDisplay: getComputedStyle(legacyPromptShadow).display,
        probeBadgeHidden: probeStyle('probe-badge-hidden'),
        probeBadgeEmpty: probeStyle('probe-badge-empty'),
        probeBannerEmptyUnhidden: probeStyle('probe-banner-empty-unhidden'),
        probeBannerVisible: probeStyle('probe-banner-visible'),
        probeApiEmptyUnhidden: probeStyle('probe-api-empty-unhidden'),
        probeApiVisible: probeStyle('probe-api-visible'),
        probeInlineFlexHidden: probeStyle('probe-inline-flex-hidden'),
        probePoolResetHidden: probeStyle('probe-pool-reset-hidden'),
        tipIdleWillChange,
        tipVisibleClassWillChange,
        tipRemovedClassWillChange,
        tipDataVisibleWillChange
      };
    })()`);

    assert.ok(report.shadowAccounts.totalHidden >= 10);
    assert.deepEqual(report.shadowAccounts.leaked, []);
    assert.ok(report.shadowSettings.totalHidden >= 50);
    assert.deepEqual(report.shadowSettings.leaked, []);
    assert.deepEqual(report.lightAccounts.leaked, []);
    assert.deepEqual(report.lightSettings.leaked, []);

    assert.equal(report.heroWarnShadow.display, 'none');
    assert.equal(report.heroWarnShadow.height, 0);
    assert.equal(report.heroApiShadow.display, 'none');
    assert.equal(report.heroApiShadow.height, 0);
    assert.equal(report.cmdHintShadowDisplay, 'none');
    assert.equal(report.legacyPromptShadowDisplay, 'none');

    assert.equal(report.probeBadgeHidden.display, 'none');
    assert.equal(report.probeBadgeEmpty.display, 'none');
    assert.equal(report.probeBannerEmptyUnhidden.display, 'none');
    assert.equal(report.probeBannerEmptyUnhidden.height, 0);
    assert.equal(report.probeBannerVisible.display, 'inline-flex');
    assert.ok(report.probeBannerVisible.height > 0);
    assert.equal(report.probeApiEmptyUnhidden.display, 'none');
    assert.equal(report.probeApiVisible.display, 'inline-flex');
    assert.equal(report.probeInlineFlexHidden.display, 'none');
    assert.equal(report.probePoolResetHidden.display, 'none');

    assert.equal(report.tipIdleWillChange, 'auto');
    assert.equal(report.tipVisibleClassWillChange, 'transform, opacity');
    assert.equal(report.tipRemovedClassWillChange, 'auto');
    assert.equal(report.tipDataVisibleWillChange, 'transform, opacity');
  } finally {
    try { cdp?.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('R38-02 静态样式断言：#ag-ci-hover-tip 隐藏态 will-change: auto，显示态开启 transform, opacity', () => {
  const blocks = extractCssRuleBlocks(insightsMod.SIDEBAR_INSIGHTS_HOST_CSS);
  const baseBlock = blocks.find((b) => b.selectors.includes('#ag-ci-hover-tip'));
  assert.ok(baseBlock);
  assert.match(baseBlock.body, /will-change\s*:\s*auto\s*;/i);
  assert.doesNotMatch(baseBlock.body, /will-change\s*:\s*transform/i);

  const visibleBlock = blocks.find((b) =>
    b.selectors.includes('#ag-ci-hover-tip.is-visible')
    && b.selectors.includes('#ag-ci-hover-tip[data-visible="true"]')
  );
  assert.ok(visibleBlock);
  assert.match(visibleBlock.body, /will-change\s*:\s*transform\s*,\s*opacity\s*;/i);
});

test('R38-02 buildSessionRequestDetail 缓存命中率与总 Token 口径：覆盖 inputIncludesCache true/false 与 cacheWriteTokens', () => {
  const doc = createMockDoc();
  const box = insightsMod.buildSessionRequestDetail(doc, {
    sessionCalls: [
      {
        stepIndex: 1,
        modelLabel: 'Case-A-Included-100',
        inputTokens: 1000,
        cacheReadTokens: 1000,
        outputTokens: 200,
        inputIncludesCache: true,
        durationSec: 2.0
      },
      {
        stepIndex: 2,
        modelLabel: 'Case-B-Included-With-Separate-Write',
        inputTokens: 1000,
        cacheReadTokens: 400,
        cacheWriteTokens: 200,
        outputTokens: 100,
        inputIncludesCache: true,
        cacheCreationTokensIncluded: false,
        durationSec: 3.0
      },
      {
        stepIndex: 3,
        modelLabel: 'Case-C-Included-With-Embedded-Write',
        inputTokens: 1000,
        cacheReadTokens: 400,
        cacheWriteTokens: 200,
        outputTokens: 100,
        inputIncludesCache: true,
        cacheCreationTokensIncluded: true,
        durationSec: 4.0
      },
      {
        stepIndex: 4,
        modelLabel: 'Case-D-Excluded-Separate-Write',
        inputTokens: 200,
        cacheWriteTokens: 300,
        cacheReadTokens: 500,
        outputTokens: 100,
        inputIncludesCache: false,
        durationSec: 5.0
      },
      {
        stepIndex: 5,
        modelLabel: 'Case-E-Excluded-Understated-Total',
        inputTokens: 200,
        cacheCreationInputTokens: 300,
        cacheReadTokens: 500,
        outputTokens: 100,
        totalTokens: 800,
        inputIncludesCache: false,
        durationSec: 6.0
      },
      {
        stepIndex: 6,
        modelLabel: 'Case-F-Excluded-Larger-Explicit-Total',
        inputTokens: 200,
        cacheCreationInputTokens: 300,
        cacheReadTokens: 500,
        outputTokens: 100,
        totalTokens: 1300,
        inputIncludesCache: false,
        durationSec: 7.0
      },
      {
        stepIndex: 7,
        modelLabel: 'Case-G-Excluded-Embedded-Write',
        inputTokens: 500,
        cacheCreationInputTokens: 300,
        cacheReadTokens: 500,
        outputTokens: 100,
        inputIncludesCache: false,
        cacheCreationTokensIncluded: true,
        durationSec: 8.0
      }
    ],
    contextByStep: []
  }, {});

  assert.ok(box);
  const rows = box.querySelectorAll('.ag-ci-sess-req-item');
  assert.equal(rows.length, 7);

  const byStepNum = new Map();
  for (const row of rows) {
    byStepNum.set(row.getAttribute('data-om-ci-session-req-step'), {
      left: row.children[0].textContent,
      right: row.children[1].textContent
    });
  }

  assert.match(byStepNum.get('1').right, /1\.2K · 2\.0s · 100%/);
  assert.match(byStepNum.get('2').right, /1\.3K · 3\.0s · 33%/);
  assert.match(byStepNum.get('3').right, /1\.1K · 4\.0s · 40%/);
  assert.match(byStepNum.get('4').right, /1\.1K · 5\.0s · 50%/);
  assert.match(byStepNum.get('5').right, /1\.1K · 6\.0s · 50%/);
  assert.match(byStepNum.get('6').right, /1\.3K · 7\.0s · 50%/);
  assert.match(byStepNum.get('7').right, /1\.1K · 8\.0s · 50%/);
});

test('R38-02 buildSessionRequestDetail 保留无 stepIndex 调用并按时间与原序稳定排序及优雅展示序号', () => {
  const doc = createMockDoc();

  const cliOnlyBox = insightsMod.buildSessionRequestDetail(doc, {
    sessionCalls: [
      {
        requestId: 'cli-later',
        modelLabel: 'CLI-Later',
        createdAt: '2026-12-25T10:05:00Z',
        inputTokens: 1000,
        cacheReadTokens: 1000,
        outputTokens: 100,
        inputIncludesCache: true,
        durationSec: 1.5
      },
      {
        requestId: 'cli-earlier',
        stepIndex: null,
        modelLabel: 'CLI-Earlier',
        timestamp: Date.parse('2026-12-25T10:01:00Z'),
        inputTokens: 200,
        cacheWriteTokens: 300,
        cacheReadTokens: 500,
        outputTokens: 100,
        durationSec: 2.5
      },
      {
        requestId: 'cli-notime-a',
        stepIndex: '',
        modelLabel: 'Proxy-NoTime-A',
        inputTokens: 400,
        cacheReadTokens: 600,
        outputTokens: 50,
        durationSec: 3.0
      },
      {
        requestId: 'cli-notime-b',
        modelLabel: 'Proxy-NoTime-B',
        inputTokens: 500,
        cacheReadTokens: 500,
        outputTokens: 50,
        durationSec: 4.0
      }
    ],
    contextByStep: [
      {
        stepIndex: 0,
        usedTokens: 9999,
        maxTokens: 20000,
        groups: [{ label: 'ShouldNotMatchNullStep', tokens: 9999 }]
      }
    ]
  }, {});

  assert.ok(cliOnlyBox);
  const rows = cliOnlyBox.querySelectorAll('.ag-ci-sess-req-item');
  assert.equal(rows.length, 4);

  assert.equal(rows[0].children[0].textContent, '#4 · Proxy-NoTime-B');
  assert.equal(rows[1].children[0].textContent, '#3 · Proxy-NoTime-A');
  assert.equal(rows[2].children[0].textContent, '#2 · CLI-Later');
  assert.equal(rows[3].children[0].textContent, '#1 · CLI-Earlier');

  assert.match(rows[2].children[1].textContent, /1\.1K · 1\.5s · 100%/);
  assert.match(rows[3].children[1].textContent, /1\.1K · 2\.5s · 50%/);
  assert.equal(rows[3].getAttribute('data-om-ci-session-req-step'), '');

  const detailHost = cliOnlyBox.querySelector('[data-om-ci-session-req-detail="true"]');
  assert.ok(detailHost);
  assert.equal(detailHost.hidden, false);
  assert.doesNotMatch(detailHost.children[0].textContent, /S0/);
  assert.match(detailHost.children[0].textContent, /#4/);
  assert.ok(detailHost.querySelector('[data-om-ci-session-req-noseg="true"]'));

  rows[3].click();
  assert.equal(rows[3].getAttribute('aria-pressed'), 'true');
  assert.match(detailHost.children[0].textContent, /#1/);
  assert.ok(detailHost.querySelector('[data-om-ci-session-req-noseg="true"]'));

  rows[3].click();
  assert.equal(rows[3].getAttribute('aria-pressed'), 'false');
  assert.equal(detailHost.hidden, true);

  const mixedBox = insightsMod.buildSessionRequestDetail(doc, {
    sessionCalls: [
      { requestId: 'ext-1', modelLabel: 'External-CLI', inputTokens: 200, cacheReadTokens: 800, outputTokens: 100, durationSec: 1.2 },
      { stepIndex: 2, modelLabel: 'Native-Step2', inputTokens: 1000, cacheReadTokens: 500, outputTokens: 100, inputIncludesCache: true, durationSec: 2.0 },
      { stepIndex: 1, modelLabel: 'Native-Step1', inputTokens: 1000, cacheReadTokens: 1000, outputTokens: 100, inputIncludesCache: true, durationSec: 1.0 }
    ],
    contextByStep: [
      { stepIndex: 1, usedTokens: 5000, maxTokens: 20000, groups: [{ label: 'Messages', tokens: 5000 }] }
    ]
  }, {});

  assert.ok(mixedBox);
  const mixedRows = mixedBox.querySelectorAll('.ag-ci-sess-req-item');
  assert.equal(mixedRows.length, 3);
  assert.equal(mixedRows[0].children[0].textContent, '#3 · External-CLI');
  assert.equal(mixedRows[1].children[0].textContent, 'S2 · Native-Step2');
  assert.equal(mixedRows[2].children[0].textContent, 'S1 · Native-Step1');
  assert.equal(mixedRows[2].getAttribute('aria-pressed'), 'true');
});
