'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  resolveDefaultAppDataDirs,
  resetWslAppDataCache,
  findTranscriptPath,
  findTranscriptPathAsync,
  extractLinksFromMarkdown,
  renderInlineMarkdownToHtml,
  getSessionExportMetaAsync,
  exportSessionTranscriptAsync
} = require('../lib/meter-session-export');

const sessionExportUi = require('../src/renderer/session-export.js');

function makeDirent(name, isDir = true) {
  return {
    name,
    isDirectory: () => isDir,
    isSymbolicLink: () => false
  };
}

function createMockNode(tag) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const styleProps = new Map();
  const el = {
    tagName: String(tag || 'DIV').toUpperCase(),
    id: '',
    children: [],
    parentElement: null,
    isConnected: true,
    hidden: false,
    disabled: false,
    style: {
      left: '',
      right: '',
      top: '',
      bottom: '',
      setProperty: (k, v) => styleProps.set(k, String(v)),
      getPropertyValue: (k) => styleProps.get(k) || ''
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined ? !classes.has(c) : force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c)
    },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    _text: '',
    _innerHTML: '',
    get textContent() { return el._text; },
    set textContent(v) { el._text = String(v ?? ''); },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(v) { el._innerHTML = String(v ?? ''); },
    setAttribute: (k, v) => {
      attrs.set(k, String(v));
      if (k === 'id') el.id = String(v);
    },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : (k === 'id' ? el.id : null)),
    removeAttribute: (k) => {
      attrs.delete(k);
      if (k === 'id') el.id = '';
    },
    appendChild: (ch) => {
      if (ch.parentElement) ch.parentElement.children = ch.parentElement.children.filter((x) => x !== ch);
      ch.parentElement = el;
      ch.isConnected = true;
      el.children.push(ch);
      return ch;
    },
    insertBefore: (ch, ref) => {
      if (ch.parentElement) ch.parentElement.children = ch.parentElement.children.filter((x) => x !== ch);
      ch.parentElement = el;
      ch.isConnected = true;
      const idx = el.children.indexOf(ref);
      if (idx >= 0) el.children.splice(idx, 0, ch);
      else el.children.push(ch);
      return ch;
    },
    remove: () => {
      if (el.parentElement) {
        el.parentElement.children = el.parentElement.children.filter((x) => x !== el);
        el.parentElement = null;
      }
      el.isConnected = false;
    },
    contains: (other) => {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get nextElementSibling() {
      if (!el.parentElement) return null;
      const idx = el.parentElement.children.indexOf(el);
      return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
    },
    get firstElementChild() { return el.children[0] || null; },
    get lastElementChild() { return el.children[el.children.length - 1] || null; },
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((x) => x !== fn));
    },
    matches: (sel) => {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p === '[data-testid="conversation-view"]') return el.getAttribute('data-testid') === 'conversation-view';
        if (p === '[data-testid="cascade-system-message-toolbar"]') return el.getAttribute('data-testid') === 'cascade-system-message-toolbar';
        if (p === '[data-testid="conversation-header"]') return el.getAttribute('data-testid') === 'conversation-header';
        if (p === '[data-testid="titlebar-more-actions"]') return el.getAttribute('data-testid') === 'titlebar-more-actions';
        if (p === '[data-testid="breadcrumb-segment"]') return el.getAttribute('data-testid') === 'breadcrumb-segment';
        if (p === '[data-pane-id]') return el.getAttribute('data-pane-id') !== null;
        if (p === '[data-cascade-id]') return el.getAttribute('data-cascade-id') !== null;
        if (p === '[data-conversation-id]') return el.getAttribute('data-conversation-id') !== null;
        if (p === '[data-session-id]') return el.getAttribute('data-session-id') !== null;
        if (p === '[data-index]') return el.getAttribute('data-index') !== null;
        if (p === '[data-turn-number]') return el.getAttribute('data-turn-number') !== null;
        if (p === '[data-turn-order]') return el.getAttribute('data-turn-order') !== null;
        if (p === '[data-turn-index]') return el.getAttribute('data-turn-index') !== null;
        if (p === '[data-ag-turn-share-btn="true"]') return el.getAttribute('data-ag-turn-share-btn') === 'true';
        if (p === '.conv-header') return el.classList.contains('conv-header');
        if (p === '.ag-topbar-share-label') return el.classList.contains('ag-topbar-share-label');
        if (p === '[class*="@container/titlebar"]') return el.className.includes('@container/titlebar');
        if (p === '#ag-context-meter') return el.id === 'ag-context-meter';
        if (p === '#ag-session-export-modal-host') return el.id === 'ag-session-export-modal-host';
        if (p === '#ag-topbar-share-btn') return el.id === 'ag-topbar-share-btn';
        if (p === '#ag-session-status-pill-host') return el.id === 'ag-session-status-pill-host';
        if (p === '[data-testid="side-question-tab-conversation"]') return el.getAttribute('data-testid') === 'side-question-tab-conversation';
        if (p === '[data-side-question]') return el.getAttribute('data-side-question') !== null;
        if (p === '.side-question-container') return el.classList.contains('side-question-container');
        return false;
      });
    },
    closest: (sel) => {
      let cur = el;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
    querySelectorAll: (sel) => {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    getBoundingClientRect: () => el.__rect || { left: 0, top: 0, width: 640, height: 800, right: 640, bottom: 800 }
  };
  return el;
}

function createMockDoc(head, body) {
  const doc = {
    head,
    body,
    documentElement: createMockNode('html'),
    activeElement: null,
    createElement: createMockNode,
    getElementById: (id) => {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  return doc;
}

test('R16-05A: options.wslHomes 探测 WSL2 会话日志并端到端导出无 TRANSCRIPT_NOT_FOUND', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wsl-homes-'));
  try {
    const fakeWslHome = path.join(tmpRoot, 'wsl-ubuntu-home-alice');
    const cid = 'wsl2-session-9901';
    const logsDir = path.join(fakeWslHome, '.gemini', 'antigravity-cli', 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const steps = [
      {
        step_index: 1,
        type: 'USER_INPUT',
        created_at: '2026-12-20T08:00:00.000Z',
        content: '<USER_REQUEST>\n检查 WSL2 导出链路\n</USER_REQUEST>'
      },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-20T08:00:04.000Z',
        model: 'gemini-4-neon',
        content: 'WSL2 会话已成功读取。'
      }
    ];
    const transcriptFile = path.join(logsDir, 'transcript.jsonl');
    fs.writeFileSync(transcriptFile, steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');

    const emptyLocalHome = path.join(tmpRoot, 'win-empty-home');
    fs.mkdirSync(emptyLocalHome, { recursive: true });

    const dirs = resolveDefaultAppDataDirs({
      platform: 'win32',
      homeDir: emptyLocalHome,
      wslHomes: [fakeWslHome]
    });
    assert.ok(dirs.some((d) => d.toLowerCase().endsWith(path.join('.gemini', 'antigravity').toLowerCase())));
    assert.ok(dirs.some((d) => d.toLowerCase().endsWith(path.join('.gemini', 'antigravity-cli').toLowerCase())));

    const located = findTranscriptPath(cid, {
      platform: 'win32',
      homeDir: emptyLocalHome,
      wslHomes: [fakeWslHome]
    });
    assert.ok(located);
    assert.equal(path.resolve(located.transcriptPath), path.resolve(transcriptFile));

    const meta = await getSessionExportMetaAsync(cid, {
      platform: 'win32',
      homeDir: emptyLocalHome,
      wslHomes: [fakeWslHome]
    });
    assert.equal(meta.ok, true);
    assert.equal(meta.totalTurns, 1);

    const exported = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md', returnContent: true },
      { platform: 'win32', homeDir: emptyLocalHome, wslHomes: [fakeWslHome] }
    );
    assert.equal(exported.ok, true);
    assert.ok(exported.content.includes('WSL2 会话已成功读取'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('R16-05B: Windows \\\\wsl.localhost 目录探测带短 TTL 缓存、跳过 Docker 发行版且受时间预算保护', async () => {
  const existingPaths = new Set([
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini',
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity',
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity-cli',
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity\\brain\\wsl-unc-101\\.system_generated\\logs\\transcript.jsonl'
  ]);
  let readdirCalls = 0;
  let clockMs = 10000;
  const mockFs = {
    readdirSync: (dirPath) => {
      readdirCalls += 1;
      const key = String(dirPath).toLowerCase();
      if (key === '\\\\wsl.localhost') {
        return [makeDirent('docker-desktop'), makeDirent('docker-desktop-data'), makeDirent('Ubuntu-24.04')];
      }
      if (key === '\\\\wsl.localhost\\ubuntu-24.04\\home') {
        return [makeDirent('dev')];
      }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
    existsSync: (targetPath) => existingPaths.has(String(targetPath))
  };

  resetWslAppDataCache(mockFs);
  const dirs1 = resolveDefaultAppDataDirs({
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: mockFs,
    includeWsl: true,
    wslCacheTtlMs: 5000,
    now: () => clockMs
  });
  assert.ok(dirs1.includes('\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity'));
  assert.ok(dirs1.includes('\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity-cli'));
  assert.equal(dirs1.some((d) => d.toLowerCase().includes('docker-desktop')), false);
  const callsAfterFirst = readdirCalls;
  assert.equal(callsAfterFirst, 2);

  clockMs += 2000;
  const dirs2 = resolveDefaultAppDataDirs({
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: mockFs,
    includeWsl: true,
    wslCacheTtlMs: 5000,
    now: () => clockMs
  });
  assert.deepEqual(dirs2, dirs1);
  assert.equal(readdirCalls, callsAfterFirst);

  const hit = findTranscriptPath('wsl-unc-101', {
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: mockFs,
    includeWsl: true,
    wslCacheTtlMs: 5000,
    now: () => clockMs
  });
  assert.ok(hit);
  assert.equal(
    hit.transcriptPath,
    '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.gemini\\antigravity\\brain\\wsl-unc-101\\.system_generated\\logs\\transcript.jsonl'
  );
  assert.equal(readdirCalls, callsAfterFirst);

  clockMs += 6000;
  resolveDefaultAppDataDirs({
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: mockFs,
    includeWsl: true,
    wslCacheTtlMs: 5000,
    now: () => clockMs
  });
  assert.ok(readdirCalls > callsAfterFirst);

  let budgetClock = 0;
  let scannedDistros = 0;
  const slowMockFs = {
    readdirSync: (dirPath) => {
      const key = String(dirPath).toLowerCase();
      if (key === '\\\\wsl.localhost') {
        return [makeDirent('DistroA'), makeDirent('DistroB'), makeDirent('DistroC')];
      }
      scannedDistros += 1;
      budgetClock += 40;
      return [makeDirent('alice')];
    },
    existsSync: () => false
  };
  resolveDefaultAppDataDirs({
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: slowMockFs,
    includeWsl: true,
    wslSyncBudgetMs: 30,
    now: () => budgetClock
  });
  assert.equal(scannedDistros, 1);

  const stalledFsp = {
    readdir: () => new Promise(() => {}),
    access: () => new Promise(() => {})
  };
  const asyncStart = Date.now();
  const asyncMiss = await findTranscriptPathAsync('wsl-slow-timeout-1', {
    platform: 'win32',
    homeDir: 'C:\\Users\\tester',
    fs: { existsSync: () => false, readdirSync: () => [] },
    fsp: stalledFsp,
    includeWsl: true,
    wslProbeTimeoutMs: 40
  });
  const elapsed = Date.now() - asyncStart;
  assert.equal(asyncMiss, null);
  assert.ok(elapsed < 1000);
});

test('R16-05C: __bold__ 词边界守卫、*italic* 紧贴非空白守卫与 Markdown 链接同引号 title 解析', () => {
  assert.equal(renderInlineMarkdownToHtml('__bold__'), '<strong>bold</strong>');
  assert.equal(renderInlineMarkdownToHtml('This is __bold__.'), 'This is <strong>bold</strong>.');
  assert.equal(renderInlineMarkdownToHtml('中文__加粗__中文'), '中文<strong>加粗</strong>中文');
  assert.equal(renderInlineMarkdownToHtml('(__bold__)'), '(<strong>bold</strong>)');

  assert.equal(renderInlineMarkdownToHtml('__init__.py'), '__init__.py');
  assert.equal(renderInlineMarkdownToHtml('src/pkg/__init__.py'), 'src/pkg/__init__.py');
  assert.equal(renderInlineMarkdownToHtml('obj.__proto__'), 'obj.__proto__');
  assert.equal(
    renderInlineMarkdownToHtml('Compare foo__bar and baz__qux on the same line'),
    'Compare foo__bar and baz__qux on the same line'
  );
  assert.equal(
    renderInlineMarkdownToHtml('Identifiers alpha_beta_one and gamma_delta_two stay intact'),
    'Identifiers alpha_beta_one and gamma_delta_two stay intact'
  );
  assert.equal(renderInlineMarkdownToHtml('__ not bold __'), '__ not bold __');

  assert.equal(renderInlineMarkdownToHtml('2 * 3 * 4 = 24'), '2 * 3 * 4 = 24');
  assert.equal(renderInlineMarkdownToHtml('a * b + c * d'), 'a * b + c * d');
  assert.equal(renderInlineMarkdownToHtml('* not italic * and *a * b*'), '* not italic * and *a * b*');
  assert.equal(renderInlineMarkdownToHtml('Use *italic* and *x* here'), 'Use <em>italic</em> and <em>x</em> here');
  assert.equal(renderInlineMarkdownToHtml('中文*强调*文本'), '中文<em>强调</em>文本');

  const apostropheFileLine = "查看 [报告](file:///d:/Users/O'Brien/report's.md) 与 [草案](file:///d:/My Docs/O'Brien's 'final') 和 [单引号目录](file:///d:/dir/'quoted')";
  const apostropheHtml = renderInlineMarkdownToHtml(apostropheFileLine);
  assert.ok(apostropheHtml.includes("href=\"file:///d:/Users/O&#39;Brien/report&#39;s.md\""));
  assert.ok(apostropheHtml.includes("href=\"file:///d:/My Docs/O&#39;Brien&#39;s &#39;final&#39;\""));
  assert.ok(apostropheHtml.includes("href=\"file:///d:/dir/&#39;quoted&#39;\""));

  const extractedApostrophe = extractLinksFromMarkdown(apostropheFileLine);
  assert.deepEqual(
    extractedApostrophe.map((l) => l.url),
    [
      "file:///d:/Users/O'Brien/report's.md",
      "file:///d:/My Docs/O'Brien's 'final'",
      "file:///d:/dir/'quoted'"
    ]
  );

  const titledDouble = renderInlineMarkdownToHtml('[Docs](https://example.com/guide "O\'Brien\'s guide")');
  assert.ok(titledDouble.includes('href="https://example.com/guide"'));
  assert.ok(titledDouble.includes('title="O&#39;Brien&#39;s guide"'));

  const titledSingle = renderInlineMarkdownToHtml("[Docs](https://example.com/guide 'Single Title')");
  assert.ok(titledSingle.includes('href="https://example.com/guide"'));
  assert.ok(titledSingle.includes('title="Single Title"'));

  const mismatchedQuote = renderInlineMarkdownToHtml('[Bad](file:///d:/a/b.md "mismatch\')');
  assert.equal(mismatchedQuote.includes('title="mismatch"'), false);
  assert.ok(mismatchedQuote.includes('href="file:///d:/a/b.md &quot;mismatch&#39;"'));

  const angleTitled = renderInlineMarkdownToHtml('[Guide](<file:///d:/My Docs/O\'Brien\'s.md> "Local Guide")');
  assert.ok(angleTitled.includes("href=\"file:///d:/My Docs/O&#39;Brien&#39;s.md\""));
});

test('R16-06A: syncShareEntrypoints 在 400ms 内感知新增工具栏并即时更新上一回合 data-ag-turn-is-last', () => {
  const head = createMockNode('head');
  const body = createMockNode('body');
  const header = createMockNode('div');
  header.setAttribute('data-testid', 'conversation-header');
  const rightGroup = createMockNode('div');
  const moreBtn = createMockNode('button');
  moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  rightGroup.appendChild(moreBtn);
  header.appendChild(rightGroup);
  body.appendChild(header);

  const convView = createMockNode('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const tb1 = createMockNode('div');
  tb1.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const tb2 = createMockNode('div');
  tb2.setAttribute('data-testid', 'cascade-system-message-toolbar');
  convView.appendChild(tb1);
  convView.appendChild(tb2);
  body.appendChild(convView);

  const doc = createMockDoc(head, body);
  const ctrl = sessionExportUi.createSessionExportController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, getComputedStyle: () => ({ getPropertyValue: () => '' }) },
    lang: 'zh-CN',
    shareButtonPosition: 'top-right',
    getHeaderElement: () => header,
    getConversationContainer: () => convView,
    isConversationActive: () => true,
    getActiveSessionId: () => 'conv-400ms-turn'
  });

  ctrl.start();
  const btn1 = tb1.querySelector('[data-ag-turn-share-btn="true"]');
  const btn2 = tb2.querySelector('[data-ag-turn-share-btn="true"]');
  assert.ok(btn1 && btn2);
  assert.equal(btn1.getAttribute('data-ag-turn-is-last'), 'false');
  assert.equal(btn2.getAttribute('data-ag-turn-is-last'), 'true');

  const unchanged = ctrl.syncShareEntrypoints();
  assert.equal(unchanged.skipped, true);

  const tb3 = createMockNode('div');
  tb3.setAttribute('data-testid', 'cascade-system-message-toolbar');
  convView.appendChild(tb3);

  const afterReply = ctrl.syncShareEntrypoints();
  assert.equal(Boolean(afterReply.skipped), false);
  assert.equal(afterReply.turnButtonsMounted, 3);
  const btn3 = tb3.querySelector('[data-ag-turn-share-btn="true"]');
  assert.ok(btn3);
  assert.equal(btn2.getAttribute('data-ag-turn-is-last'), 'false');
  assert.equal(btn3.getAttribute('data-ag-turn-is-last'), 'true');

  const tb3Replacement = createMockNode('div');
  tb3Replacement.setAttribute('data-testid', 'cascade-system-message-toolbar');
  tb3.remove();
  convView.appendChild(tb3Replacement);

  const afterSwap = ctrl.syncShareEntrypoints();
  assert.equal(Boolean(afterSwap.skipped), false);
  assert.ok(tb3Replacement.querySelector('[data-ag-turn-share-btn="true"]'));

  ctrl.dispose();
});

test('R16-06B: Antigravity 2.43.1 双栏分屏优先匹配焦点所在或 URL ?focused=<uuid> 的活跃窗格', () => {
  const head = createMockNode('head');
  const body = createMockNode('body');

  const leftUuid = '11111111-1111-4111-8111-111111111111';
  const rightUuid = '22222222-2222-4222-8222-222222222222';

  const leftPane = createMockNode('div');
  leftPane.setAttribute('data-pane-id', leftUuid);
  const leftHeader = createMockNode('div');
  leftHeader.setAttribute('data-testid', 'conversation-header');
  const leftRightGroup = createMockNode('div');
  const leftMoreBtn = createMockNode('button');
  leftMoreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  leftRightGroup.appendChild(leftMoreBtn);
  leftHeader.appendChild(leftRightGroup);
  const leftView = createMockNode('div');
  leftView.setAttribute('data-testid', 'conversation-view');
  leftView.setAttribute('data-cascade-id', leftUuid);
  leftView.__rect = { left: 0, top: 44, width: 640, height: 756, right: 640, bottom: 800 };
  const leftInput = createMockNode('textarea');
  leftView.appendChild(leftInput);
  leftPane.appendChild(leftHeader);
  leftPane.appendChild(leftView);

  const rightPane = createMockNode('div');
  rightPane.setAttribute('data-pane-id', rightUuid);
  const rightHeader = createMockNode('div');
  rightHeader.setAttribute('data-testid', 'conversation-header');
  const rightRightGroup = createMockNode('div');
  const rightMoreBtn = createMockNode('button');
  rightMoreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  rightRightGroup.appendChild(rightMoreBtn);
  rightHeader.appendChild(rightRightGroup);
  const rightView = createMockNode('div');
  rightView.setAttribute('data-testid', 'conversation-view');
  rightView.setAttribute('data-cascade-id', rightUuid);
  rightView.__rect = { left: 640, top: 44, width: 640, height: 756, right: 1280, bottom: 800 };
  const rightInput = createMockNode('textarea');
  rightView.appendChild(rightInput);
  rightPane.appendChild(rightHeader);
  rightPane.appendChild(rightView);

  body.appendChild(leftPane);
  body.appendChild(rightPane);

  const doc = createMockDoc(head, body);
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { search: `?panes=${leftUuid},${rightUuid}&focused=${rightUuid}` },
    getComputedStyle: () => ({ getPropertyValue: () => '' })
  };

  const ctrl = sessionExportUi.createSessionExportController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    shareButtonPosition: 'bottom-right',
    getHeaderElement: () => leftHeader,
    getConversationContainer: () => leftView,
    isConversationActive: () => true,
    getActiveSessionId: () => rightUuid
  });

  ctrl.start();
  const btn = ctrl.getTopbarShareButton();
  assert.ok(btn);
  assert.equal(btn.style.right, '14px');
  assert.equal(btn.style.bottom, '14px');

  ctrl.setShareButtonPrefs({ position: 'top-right' });
  assert.equal(btn.parentElement, rightRightGroup);
  assert.equal(btn.nextElementSibling, rightMoreBtn);

  ctrl.setShareButtonPrefs({ position: 'bottom-right' });
  win.location.search = '';
  doc.activeElement = rightInput;
  ctrl.syncShareEntrypoints();
  assert.equal(btn.style.right, '14px');

  doc.activeElement = leftInput;
  ctrl.syncShareEntrypoints();
  assert.equal(btn.style.right, '654px');

  doc.activeElement = null;
  win.location.search = `?focused=${rightUuid}`;
  ctrl.syncShareEntrypoints();
  assert.equal(btn.style.right, '14px');

  ctrl.dispose();
});
