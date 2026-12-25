'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  sanitizeExportFilename,
  formatReadableFileUri,
  trimBareUrlCandidate,
  extractLinksFromMarkdown,
  renderInlineMarkdownToHtml,
  renderMarkdownToHtml,
  formatExportToolOutput,
  buildStructuredTurnsFromSteps,
  parseTranscriptForExportAsync,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  getSessionExportMetaAsync,
  exportSessionTranscriptAsync
} = require('../lib/meter-session-export');

test('1. 文件名清洗符合跨平台规则并生成标准日期后缀', () => {
  const fixedDate = new Date('2026-12-05T08:00:00Z');
  assert.equal(
    sanitizeExportFilename('修复 <超链接>:导出/测试?*', fixedDate, 'md'),
    '修复 -超链接-导出-测试-2026-12-05.md'
  );
  assert.equal(sanitizeExportFilename('CON', fixedDate, 'html'), 'antigravity-session-2026-12-05.html');
  assert.equal(sanitizeExportFilename('测试 PDF 导出', fixedDate, 'pdf'), '测试 PDF 导出-2026-12-05.pdf');
  assert.equal(sanitizeExportFilename('   ', fixedDate, 'md'), 'antigravity-session-2026-12-05.md');
});

test('2. 裸 URL 尾标点与未配对括号严格剥离，保留成对括号与 file:/// 中文行号锚点', () => {
  assert.deepEqual(
    trimBareUrlCandidate('https://example.com/docs/api。'),
    { url: 'https://example.com/docs/api', suffix: '。' }
  );
  assert.deepEqual(
    trimBareUrlCandidate('https://example.com/a/b).'),
    { url: 'https://example.com/a/b', suffix: ').' }
  );
  assert.deepEqual(
    trimBareUrlCandidate('https://en.wikipedia.org/wiki/Foo_(bar)'),
    { url: 'https://en.wikipedia.org/wiki/Foo_(bar)', suffix: '' }
  );
  assert.deepEqual(
    trimBareUrlCandidate('https://example.com/page），'),
    { url: 'https://example.com/page', suffix: '），' }
  );

  const fileInfo = formatReadableFileUri('file:///d:/my%20docs/%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%95.md#L10-L20');
  assert.equal(fileInfo.localPath, 'D:\\my docs\\中文测试.md');
  assert.equal(fileInfo.anchor, '#L10-L20');
  assert.equal(fileInfo.displayText, 'D:\\my docs\\中文测试.md#L10-L20');
});

test('3. 超链接保真与代码块隔离：标准链接、裸 URL、file:/// 锚点转安全 <a>，代码块内 URL 保持原样', () => {
  const md = [
    '查看 [官方文档](https://example.com/guide) 和 [本地代码](file:///d:/work/%E6%B5%8B%E8%AF%95%20file.js#L12-L30)。',
    '直接访问（https://example.org/wiki/Node_(JS)）。或者 https://a.dev/path,',
    '行内代码里的 `https://inline-code.test/url` 和 `file:///d:/code.js#L1` 不应转为链接。',
    '危险链接 [点我](javascript:alert(1)) 应被拒绝。',
    '```js',
    'const u = "https://fence-code.test/raw";',
    'const f = "file:///d:/inside-fence.ts#L5";',
    '```'
  ].join('\n');

  const extracted = extractLinksFromMarkdown(md);
  const urls = extracted.map((x) => x.url);
  assert.ok(urls.includes('https://example.com/guide'));
  assert.ok(urls.includes('file:///d:/work/%E6%B5%8B%E8%AF%95%20file.js#L12-L30'));
  assert.ok(urls.includes('https://example.org/wiki/Node_(JS)'));
  assert.ok(urls.includes('https://a.dev/path'));
  assert.equal(urls.some((u) => u.includes('inline-code.test')), false);
  assert.equal(urls.some((u) => u.includes('fence-code.test')), false);
  assert.equal(urls.some((u) => u.includes('javascript:')), false);

  const html = renderMarkdownToHtml(md);
  assert.ok(html.includes('href="https://example.com/guide"'));
  assert.ok(html.includes('href="file:///d:/work/%E6%B5%8B%E8%AF%95%20file.js#L12-L30"'));
  assert.ok(html.includes('D:\\work\\测试 file.js#L12-L30'));
  assert.ok(html.includes('href="https://example.org/wiki/Node_(JS)"'));
  assert.ok(html.includes('href="https://a.dev/path"'));
  assert.equal(html.includes('href="https://inline-code.test/url"'), false);
  assert.equal(html.includes('href="https://fence-code.test/raw"'), false);
  assert.equal(html.includes('href="javascript:'), false);
  assert.ok(html.includes('<code class="ag-exp-inline-code">https://inline-code.test/url</code>'));
});

test('4. 端到端从真实 JSONL 导出 .md 与自包含 .html：轮次截断、思考/工具默认不导出与勾选导出、附件路径引用', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-export-test-'));
  try {
    const cid = 'test-session-1001';
    const logsDir = path.join(tmpDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const fakeBase64 = 'data:image/png;base64,' + 'A'.repeat(200);
    const steps = [
      {
        step_index: 1,
        type: 'USER_INPUT',
        created_at: '2026-12-05T01:00:00.000Z',
        content: `<USER_REQUEST>\n帮我检查链接和图片 ${fakeBase64}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nD:\\docs\\demo screenshot.png\n</ADDITIONAL_METADATA>`
      },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-05T01:00:05.000Z',
        model: 'gemini-3-pro',
        thinking: '这里是内部思考过程 SECRET_THINK',
        tool_calls: [{ name: 'read_file', args: { Path: 'D:\\work\\a.js' } }],
        content: '第一轮答复：见 [规范](https://spec.example.com) 与 [源码](file:///d:/work/a.js#L10-L20)。'
      },
      {
        step_index: 3,
        type: 'GENERIC',
        created_at: '2026-12-05T01:00:06.000Z',
        content: 'TOOL_RAW_OUTPUT_TOKEN'
      },
      {
        step_index: 4,
        type: 'USER_INPUT',
        created_at: '2026-12-05T01:02:00.000Z',
        content: '<USER_REQUEST>\n第二轮追问\n</USER_REQUEST>'
      },
      {
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-05T01:02:04.000Z',
        model: 'gemini-3-pro',
        content: '第二轮答复：https://turn2.example.com/ok.'
      }
    ];
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      steps.map((s) => JSON.stringify(s)).join('\n') + '\n',
      'utf8'
    );

    const meta = await getSessionExportMetaAsync(cid, { appDataDir: tmpDir });
    assert.equal(meta.ok, true);
    assert.equal(meta.totalTurns, 2);

    const outMdPath = path.join(tmpDir, 'out-turn1.md');
    const mdRes = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md', maxTurn: 1, outputPath: outMdPath, returnContent: true },
      { appDataDir: tmpDir }
    );
    assert.equal(mdRes.ok, true);
    assert.equal(mdRes.exportedTurns, 1);
    assert.equal(fs.existsSync(outMdPath), true);
    assert.ok(mdRes.content.includes('[规范](https://spec.example.com)'));
    assert.ok(mdRes.content.includes('[源码](file:///d:/work/a.js#L10-L20)'));
    assert.ok(mdRes.content.includes('demo screenshot.png'));
    assert.equal(mdRes.content.includes('AAAA'.repeat(20)), false);
    assert.equal(mdRes.content.includes('SECRET_THINK'), false);
    assert.equal(mdRes.content.includes('TOOL_RAW_OUTPUT_TOKEN'), false);
    assert.equal(mdRes.content.includes('第二轮追问'), false);

    const outHtmlPath = path.join(tmpDir, 'out-full.html');
    const htmlRes = await exportSessionTranscriptAsync(
      {
        conversationId: cid,
        format: 'html',
        includeThinking: true,
        includeTools: true,
        outputPath: outHtmlPath,
        returnContent: true
      },
      { appDataDir: tmpDir }
    );
    assert.equal(htmlRes.ok, true);
    assert.equal(htmlRes.exportedTurns, 2);
    assert.ok(htmlRes.content.startsWith('<!DOCTYPE html>'));
    assert.ok(htmlRes.content.includes('SECRET_THINK'));
    assert.ok(htmlRes.content.includes('TOOL_RAW_OUTPUT_TOKEN'));
    assert.ok(htmlRes.content.includes('href="https://turn2.example.com/ok"'));
    assert.ok(htmlRes.content.includes('prefers-color-scheme: dark'));

    const cancelRes = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md' },
      { appDataDir: tmpDir, showSaveDialog: async () => ({ canceled: true }) }
    );
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.canceled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. 渲染层 AGSessionExport 支持弹窗配置与幂等 dispose', () => {
  const mod = require('../src/renderer/session-export.js');
  assert.equal(typeof mod.createSessionExportController, 'function');
  assert.ok(mod.SESSION_EXPORT_I18N['zh-CN'].modalTitle);
  assert.ok(mod.SESSION_EXPORT_I18N['zh-TW'].modalTitle);
  assert.ok(mod.SESSION_EXPORT_I18N.en.modalTitle);
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(mod.SESSION_EXPORT_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `session-export ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});

test('6. PDF 导出全链路：支持内置精美模板、品牌落款开关、强调色同步、Electron 原生落盘与免改盘 print-html 兜底', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-export-pdf-test-'));
  try {
    const cid = 'test-pdf-session-2002';
    const logsDir = path.join(tmpDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const steps = [
      { step_index: 1, type: 'USER_INPUT', created_at: '2026-12-06T08:00:00.000Z', content: '<USER_REQUEST>\n整理一份分享文档\n</USER_REQUEST>' },
      { step_index: 2, type: 'PLANNER_RESPONSE', created_at: '2026-12-06T08:00:05.000Z', model: 'gemini-4-neon', thinking: 'PDF 思考内容', content: '这是支持 **PDF** 排版模板的回答，参考 https://example.com/pdf .' }
    ];
    fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');

    const meta = await getSessionExportMetaAsync(cid, { appDataDir: tmpDir });
    assert.equal(meta.ok, true);
    assert.ok(meta.defaultPdfFilename.endsWith('.pdf'));

    let capturedHtml = '';
    const outPdfPath = path.join(tmpDir, 'share-out.pdf');
    const pdfRes = await exportSessionTranscriptAsync(
      {
        conversationId: cid,
        format: 'pdf',
        includeThinking: true,
        includeBranding: true,
        accentColor: '#ec4899',
        userLabel: 'Elvis',
        assistantLabel: 'Antigravity AI',
        fontSizePt: 12,
        outputPath: outPdfPath
      },
      {
        appDataDir: tmpDir,
        renderPdfBuffer: async ({ html }) => {
          capturedHtml = html;
          return Buffer.from('%PDF-1.4\n%fake-pdf-bytes\n', 'utf8');
        }
      }
    );
    assert.equal(pdfRes.ok, true);
    assert.equal(pdfRes.format, 'pdf');
    assert.equal(pdfRes.pdfMode, 'native-pdf');
    assert.equal(pdfRes.savedPath, outPdfPath);
    assert.equal(fs.existsSync(outPdfPath), true);
    assert.ok(fs.readFileSync(outPdfPath, 'utf8').startsWith('%PDF-1.4'));
    assert.ok(capturedHtml.includes('--accent: #ec4899;'), 'PDF 模板必须同步宿主强调色');
    assert.ok(capturedHtml.includes('Antigravity Context Viewer'), '开启品牌模板时必须展示插件标识与落款');
    assert.ok(capturedHtml.includes('data-print-mode="true"'));
    assert.ok(capturedHtml.includes('font-size: 12pt;'));
    assert.ok(capturedHtml.includes('>Elvis</div>'));
    assert.ok(capturedHtml.includes('>Antigravity AI</div>'));
    assert.ok(capturedHtml.includes('<details class="ag-exp-fold is-thinking" open>'), 'PDF 打印模式应自动展开勾选的思考过程');

    let renderInvokedOnCancel = false;
    const cancelPdfRes = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'pdf' },
      {
        appDataDir: tmpDir,
        showSaveDialog: async () => ({ canceled: true }),
        renderPdfBuffer: async () => { renderInvokedOnCancel = true; return Buffer.from('%PDF-1.4'); }
      }
    );
    assert.equal(cancelPdfRes.ok, true);
    assert.equal(cancelPdfRes.canceled, true);
    assert.equal(renderInvokedOnCancel, false);

    const printFallbackRes = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'pdf', includeBranding: false },
      { appDataDir: tmpDir }
    );
    assert.equal(printFallbackRes.ok, true);
    assert.equal(printFallbackRes.pdfMode, 'print-html');
    assert.ok(printFallbackRes.printHtml.includes('@page'));
    assert.equal(printFallbackRes.printHtml.includes('Antigravity Context Viewer'), false, '关闭模板落款开关时不应输出插件标识');

    const mdBranded = await exportSessionTranscriptAsync({ conversationId: cid, format: 'md', includeBranding: true }, { appDataDir: tmpDir });
    const mdClean = await exportSessionTranscriptAsync({ conversationId: cid, format: 'md', includeBranding: false }, { appDataDir: tmpDir });
    assert.ok(mdBranded.content.includes('Antigravity Context Viewer'));
    assert.equal(mdClean.content.includes('Antigravity Context Viewer'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. 原生分享入口与弹窗交互：顶栏/每轮按钮挂载、强调色跟随、三格式建议与幂等清理', () => {
  const mod = require('../src/renderer/session-export.js');
  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const styleProps = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      children: [],
      parentElement: null,
      isConnected: true,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      _text: '',
      _innerHTML: '',
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) || ''
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
        contains: (c) => classes.has(c)
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v ?? ''); },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) { el._innerHTML = String(v ?? ''); },
      setAttribute: (k, v) => { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : (k === 'id' ? el.id : null)),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (ch) => {
        if (ch.parentElement) ch.parentElement.children = ch.parentElement.children.filter((x) => x !== ch);
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      insertBefore: (ch, ref) => {
        if (ch.parentElement) ch.parentElement.children = ch.parentElement.children.filter((x) => x !== ch);
        ch.parentElement = el;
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
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
      },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener: (t, fn) => { if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((x) => x !== fn)); },
      click: () => { for (const fn of (listeners.get('click') || [])) fn({ target: el, preventDefault() {}, stopPropagation() {} }); },
      closest: (sel) => {
        let cur = el;
        while (cur) {
          if (sel.includes('data-ag-turn-share-btn') && cur.getAttribute('data-ag-turn-share-btn') === 'true') return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            const m = (
              (sel.includes('titlebar-more-actions') && ch.getAttribute('data-testid') === 'titlebar-more-actions')
              || (sel.includes('ag-session-status-pill-host') && ch.id === 'ag-session-status-pill-host')
              || (sel.includes('breadcrumb-segment') && ch.getAttribute('data-testid') === 'breadcrumb-segment')
              || (sel.includes('conversation-view') && ch.getAttribute('data-testid') === 'conversation-view')
              || (sel.includes('cascade-system-message-toolbar') && ch.getAttribute('data-testid') === 'cascade-system-message-toolbar')
              || (sel.includes('data-ag-turn-share-btn') && ch.getAttribute('data-ag-turn-share-btn') === 'true')
              || (sel.includes('.ag-topbar-share-label') && ch.classList.contains('ag-topbar-share-label'))
            );
            if (m) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1080, height: 36, right: 1080, bottom: 36 })
    };
    return el;
  };

  const head = makeNode('head');
  const body = makeNode('body');
  const header = makeNode('div');
  const rightGroup = makeNode('div');
  const moreBtn = makeNode('button');
  moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  rightGroup.appendChild(moreBtn);
  header.appendChild(rightGroup);
  body.appendChild(header);

  const tb1 = makeNode('div');
  tb1.setAttribute('data-testid', 'cascade-system-message-toolbar');
  const tb2 = makeNode('div');
  tb2.setAttribute('data-testid', 'cascade-system-message-toolbar');
  body.appendChild(tb1);
  body.appendChild(tb2);

  const doc = {
    head,
    body,
    documentElement: makeNode('html'),
    createElement: makeNode,
    getElementById: (id) => {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children) { const r = find(ch); if (r) return r; }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  let convActive = true;
  const ctrl = mod.createSessionExportController({
    document: doc,
    window: { getComputedStyle: () => ({ getPropertyValue: () => '' }) },
    lang: 'zh-CN',
    shareButtonPosition: 'top-right',
    getAccentColor: () => ({ accent: '#8b5cf6', accentFg: '#ffffff' }),
    getHeaderElement: () => header,
    isConversationActive: () => convActive,
    getActiveSessionId: () => 'conv-share-demo'
  });

  ctrl.start();
  const fastSkipped = ctrl.syncShareEntrypoints();
  assert.equal(fastSkipped.topbarMounted, true);
  assert.equal(fastSkipped.skipped, true, '会话与锚点未变时应走零回流快速路径');
  const mounted = ctrl.syncShareEntrypoints({ force: true });
  assert.equal(mounted.topbarMounted, true, '活动会话顶栏必须挂载原生分享按钮');
  assert.equal(mounted.turnButtonsMounted, 2, '每轮助手回复工具栏应挂载轻量分享入口');

  const shareBtn = ctrl.getTopbarShareButton();
  assert.equal(shareBtn.nextElementSibling, moreBtn, '默认右上角分享按钮应紧贴原生 ⋮ 按钮左侧');
  assert.equal(shareBtn.getAttribute('data-ag-share-pos'), 'top-right');
  assert.equal(shareBtn.getAttribute('data-show-label'), 'false', '默认应仅显示图标不显示分享文字');
  assert.equal(shareBtn.getAttribute('data-ag-ws-owned'), 'true');

  convActive = false;
  const hiddenRes = ctrl.syncShareEntrypoints();
  assert.equal(hiddenRes.topbarMounted, false);
  assert.equal(hiddenRes.turnButtonsMounted, 0);
  assert.equal(doc.getElementById('ag-topbar-share-btn'), null);

  const pal = mod.resolveHostAccentPalette(doc, {}, () => '#facc15');
  assert.equal(pal.accent, '#facc15');
  assert.equal(pal.accentFg, '#111827', '亮色强调色应自动计算深色高对比度前景文字');

  ctrl.dispose();
  assert.equal(doc.getElementById('ag-session-share-host-styles'), null);
});

test('8. 分享按钮 4 预设位置切换、文字开关与右下角悬浮球避让回归', () => {
  const mod = require('../src/renderer/session-export.js');
  const makeNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      children: [],
      parentElement: null,
      isConnected: true,
      style: { left: '', right: '', top: '', bottom: '', setProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      _text: '',
      _innerHTML: '',
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v ?? ''); },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) { el._innerHTML = String(v ?? ''); },
      setAttribute: (k, v) => { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : (k === 'id' ? el.id : null)),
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
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
      },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      addEventListener() {},
      removeEventListener() {},
      querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            const m = (
              (sel.includes('titlebar-more-actions') && ch.getAttribute('data-testid') === 'titlebar-more-actions')
              || (sel.includes('ag-session-status-pill-host') && ch.id === 'ag-session-status-pill-host')
              || (sel.includes('breadcrumb-segment') && ch.getAttribute('data-testid') === 'breadcrumb-segment')
              || (sel.includes('conversation-view') && ch.getAttribute('data-testid') === 'conversation-view')
              || (sel.includes('.ag-topbar-share-label') && ch.classList.contains('ag-topbar-share-label'))
            );
            if (m) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      getBoundingClientRect: () => el.__rect || { left: 260, top: 44, width: 960, height: 740, right: 1220, bottom: 784 }
    };
    return el;
  };

  const head = makeNode('head');
  const body = makeNode('body');
  const header = makeNode('div');
  const leftGroup = makeNode('div');
  const crumb = makeNode('span');
  crumb.setAttribute('data-testid', 'breadcrumb-segment');
  const statusPill = makeNode('div');
  statusPill.id = 'ag-session-status-pill-host';
  leftGroup.appendChild(crumb);
  leftGroup.appendChild(statusPill);
  const rightGroup = makeNode('div');
  const moreBtn = makeNode('button');
  moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  rightGroup.appendChild(moreBtn);
  header.appendChild(leftGroup);
  header.appendChild(rightGroup);
  body.appendChild(header);

  const convView = makeNode('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.__rect = { left: 260, top: 44, width: 960, height: 740, right: 1220, bottom: 784 };
  body.appendChild(convView);

  const doc = {
    head,
    body,
    documentElement: makeNode('html'),
    createElement: makeNode,
    getElementById: (id) => {
      const find = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children) { const r = find(ch); if (r) return r; }
        return null;
      };
      return find(head) || find(body);
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };

  const ctrl = mod.createSessionExportController({
    document: doc,
    window: { innerWidth: 1280, innerHeight: 800, getComputedStyle: () => ({ getPropertyValue: () => '' }) },
    lang: 'zh-CN',
    theme: 'light',
    shareButtonPosition: 'top-right',
    getHeaderElement: () => header,
    getConversationContainer: () => convView,
    getRadialOrbRect: () => ({ left: 1170, top: 730, right: 1212, bottom: 772, width: 42, height: 42 }),
    isConversationActive: () => true,
    getActiveSessionId: () => 'conv-pos-demo'
  });

  ctrl.start();
  const btn = ctrl.getTopbarShareButton();
  assert.equal(btn.getAttribute('data-ag-share-pos'), 'top-right');
  assert.equal(btn.getAttribute('data-show-label'), 'false');
  assert.equal(btn.getAttribute('data-theme'), 'light');
  assert.equal(btn.nextElementSibling, moreBtn);

  ctrl.setShareButtonPrefs({ position: 'top-left', showLabel: true });
  assert.equal(btn.getAttribute('data-ag-share-pos'), 'top-left');
  assert.equal(btn.getAttribute('data-show-label'), 'true');
  assert.equal(btn.parentElement, leftGroup);
  assert.equal(statusPill.nextElementSibling, btn, '左上角模式分享按钮应紧贴状态胶囊右侧');

  ctrl.setShareButtonPrefs({ position: 'bottom-left', showLabel: false });
  assert.equal(btn.getAttribute('data-ag-share-pos'), 'bottom-left');
  assert.equal(btn.getAttribute('data-show-label'), 'false');
  assert.equal(btn.parentElement, body);
  assert.equal(btn.style.left, '274px');
  assert.equal(btn.style.bottom, '30px');
  assert.equal(convView.style.position, undefined, '底角模式不得篡改宿主 conversation-view 定位');

  ctrl.setShareButtonPrefs({ position: 'bottom-right', showLabel: true });
  assert.equal(btn.getAttribute('data-ag-share-pos'), 'bottom-right');
  assert.equal(btn.getAttribute('data-show-label'), 'true');
  assert.equal(btn.style.right, '120px', '右下角遇到悬浮球时应自动向左避让，避免重叠');

  ctrl.setShareButtonPrefs({ position: 'top-right', showLabel: false });
  assert.equal(btn.nextElementSibling, moreBtn);
  assert.equal(btn.style.left, '');
  assert.equal(btn.style.right, '');
  assert.equal(btn.style.bottom, '');

  ctrl.dispose();
});

test('9. 每轮底部分享按钮视觉对齐：无 opacity 压暗、继承原生按钮类时不覆盖常态字色与悬停强调色', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'session-export.js'), 'utf8');
  assert.equal(/\.ag-cm-turn-share-btn\s*\{[^}]*opacity:\s*0\.72/.test(src), false, '每轮底部分享按钮不得设置 opacity: 0.72 压暗');
  assert.equal(/\.ag-cm-turn-share-btn\s*\{[^}]*var\(--muted-foreground/.test(src), false, '每轮底部分享按钮不得强行用 --muted-foreground 覆盖宿主原生字色');
  assert.ok(src.includes('data-ag-inherit-host-btn'), '继承同排原生按钮类名时应标记 data-ag-inherit-host-btn');
  assert.ok(/\.ag-cm-turn-share-btn svg\s*\{[^}]*width:\s*15\.5px/.test(src), '每轮底部分享 SVG 图标应对齐原生 15~16px 视觉比重');
});

test('10. 导出完成条「打开文件」(ag-se-open) 协同安全打开通道、HTML/MD 模式分流与向后兼容', async (t) => {
  const mod = require('../src/renderer/session-export.js');
  assert.equal(mod.SESSION_EXPORT_I18N['zh-CN'].openFileBtn, '打开文件');
  assert.equal(mod.SESSION_EXPORT_I18N['zh-TW'].openFileBtn, '開啟檔案');
  assert.equal(mod.SESSION_EXPORT_I18N.en.openFileBtn, 'Open file');

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /onOpenFile:\s*\(savedPath,\s*mode\)\s*=>\s*\{[\s\S]{0,260}browser_html[\s\S]{0,160}invokeOpenLocalFileBridge\(savedPath,\s*resolvedMode\)/);

  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_CM_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].find((file) => file && fs.existsSync(file));
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器，跳过真实弹窗 DOM 验证');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-se-open-'));
  try {
    const file = path.join(tmp, 'export-open.html');
    const seUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/session-export.js')).href;
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8">
      <script src="${seUrl}"></script>
      <script>
        (async () => {
          const check = (ok, msg) => { if (!ok) throw new Error(msg); };
          const opened = [];
          const revealed = [];
          let nextSavedPath = 'C:\\\\exports\\\\report.html';

          // A) 提供 onOpenFile + onRevealFile：.html -> browser_html, .md -> default, .json -> default
          const ctrl1 = AGSessionExport.createSessionExportController({
            document, window, lang: 'en',
            runExport: async () => ({ ok: true, savedPath: nextSavedPath }),
            onOpenFile: (p, mode) => opened.push({ p, mode }),
            onRevealFile: (p) => revealed.push(p)
          });
          ctrl1.openExportModal({ sessionId: 's-open-1', sessionTitle: 'Export Open Demo' });
          const host1 = document.getElementById('ag-session-export-modal-host');
          const sr1 = host1.shadowRoot;
          const submit1 = sr1.querySelector('#ag-se-submit');
          const open1 = sr1.querySelector('#ag-se-open');
          const reveal1 = sr1.querySelector('#ag-se-reveal');
          check(open1 && reveal1, 'ag-se-open 与 ag-se-reveal 按钮必须并排存在');
          check(open1.hidden === true && reveal1.hidden === true, '导出前两个按钮均应隐藏');

          // 导出 .html
          submit1.click();
          await new Promise((r) => setTimeout(r, 20));
          check(open1.hidden === false && reveal1.hidden === false, '导出成功后两个按钮均应显示');
          open1.click();
          reveal1.click();
          check(opened.length === 1 && opened[0].p === 'C:\\\\exports\\\\report.html' && opened[0].mode === 'browser_html', 'HTML 导出须以 browser_html 模式打开');
          check(revealed.length === 1 && revealed[0] === 'C:\\\\exports\\\\report.html', 'Show in folder 须保持正常工作');

          // 导出 .md
          nextSavedPath = 'C:\\\\exports\\\\notes.md';
          submit1.click();
          await new Promise((r) => setTimeout(r, 20));
          open1.click();
          check(opened.length === 2 && opened[1].p === 'C:\\\\exports\\\\notes.md' && opened[1].mode === 'default', 'MD 导出须以 default 模式打开');

          // 导出 .json
          nextSavedPath = 'C:\\\\exports\\\\trace.json';
          submit1.click();
          await new Promise((r) => setTimeout(r, 20));
          open1.click();
          check(opened.length === 3 && opened[2].p === 'C:\\\\exports\\\\trace.json' && opened[2].mode === 'default', 'JSON 导出须以 default 模式打开');
          ctrl1.dispose();

          // A2) onOpenFile 返回 { ok: false } 或异步 reject 时安全上报 toast 且不隐藏 ag-se-reveal、不泄漏 unhandledrejection
          const toasts = [];
          const unhandled = [];
          window.addEventListener('unhandledrejection', (ev) => { unhandled.push(ev.reason); });
          let openMode = 'fail_obj';
          const ctrlErr = AGSessionExport.createSessionExportController({
            document, window, lang: 'en',
            runExport: async () => ({ ok: true, savedPath: 'C:\\\\exports\\\\missing.md' }),
            onOpenFile: async () => {
              if (openMode === 'fail_obj') return { ok: false, status: 'not_found', error: 'File not found /private/path' };
              throw new Error('Bridge disconnected /private/path');
            },
            onRevealFile: () => ({ ok: true }),
            onToast: (msg) => toasts.push(String(msg || ''))
          });
          ctrlErr.openExportModal({ sessionId: 's-open-err', sessionTitle: 'Error Case' });
          const srErr = document.getElementById('ag-session-export-modal-host').shadowRoot;
          srErr.querySelector('#ag-se-submit').click();
          await new Promise((r) => setTimeout(r, 20));
          srErr.querySelector('#ag-se-open').click();
          await new Promise((r) => setTimeout(r, 20));
          check(toasts.includes('File was moved or deleted'), '文件丢失必须使用本地化失败提示');
          check(srErr.querySelector('#ag-se-reveal').hidden === false, '打开失败后仍须保留 Show in folder 按钮');
          openMode = 'reject';
          srErr.querySelector('#ag-se-open').click();
          await new Promise((r) => setTimeout(r, 20));
          check(toasts.includes('Unable to open file'), '桥接异常必须映射为本地化文案');
          check(!toasts.some(m => m.includes('/private/path') || m.includes('Bridge disconnected')), '后台原始错误不得泄漏');
          check(unhandled.length === 0, 'onOpenFile 异步异常不得泄漏 unhandledrejection');
          ctrlErr.dispose();

          // A3) 校验成功 / 纯文本降级 (openedAsText) / 可执行拦截 (executable_blocked) 本地化反馈一致性
          const fbToasts = [];
          let fbScenario = 'opened';
          const ctrlFb = AGSessionExport.createSessionExportController({
            document, window, lang: 'zh-CN',
            runExport: async () => ({ ok: true, savedPath: 'C:\\\\exports\\\\hook.js' }),
            onOpenFile: async () => {
              if (fbScenario === 'opened') return { ok: true, status: 'opened' };
              if (fbScenario === 'as_text') return { ok: true, status: 'opened_as_text', openedAsText: true };
              if (fbScenario === 'blocked') return { ok: false, status: 'executable_blocked' };
              if (fbScenario === 'unavailable') return { ok: false, error: 'open_api_unavailable' };
              return { ok: false, status: 'not_found' };
            },
            onRevealFile: () => ({ ok: true }),
            onToast: (msg, tone) => fbToasts.push({ msg: String(msg || ''), tone })
          });
          ctrlFb.openExportModal({ sessionId: 's-open-fb', sessionTitle: 'Feedback Case' });
          const srFb = document.getElementById('ag-session-export-modal-host').shadowRoot;
          srFb.querySelector('#ag-se-submit').click();
          await new Promise((r) => setTimeout(r, 20));
          for (const sc of ['opened', 'as_text', 'blocked', 'unavailable', 'not_found']) {
            fbScenario = sc;
            srFb.querySelector('#ag-se-open').click();
            await new Promise((r) => setTimeout(r, 20));
          }
          check(fbToasts.some((t) => t.msg.includes('已打开导出的文件') && t.tone === 'ok'), '导出文件成功打开须上报本地化成功提示');
          check(fbToasts.some((t) => t.msg.includes('已以纯文本安全打开') && t.tone === 'info'), '脚本文本降级打开须上报纯文本安全提示');
          check(fbToasts.some((t) => t.msg.includes('禁止直接运行可执行文件') && t.tone === 'err'), '可执行拦截须上报本地化安全阻止提示');
          check(fbToasts.some((t) => t.msg.includes('无法打开该文件') && t.tone === 'err'), '内部错误码 open_api_unavailable 须映射为本地化失败文案而非透传原始代码');
          check(fbToasts.some((t) => t.msg.includes('文件已被移动或删除') && t.tone === 'err'), '文件不存在须上报本地化缺失提示');
          ctrlFb.dispose();

          // B) 省略 onOpenFile：保持完全向后兼容，ag-se-open 始终隐藏，ag-se-reveal 正常显示
          const ctrl2 = AGSessionExport.createSessionExportController({
            document, window, lang: 'zh-CN',
            runExport: async () => ({ ok: true, savedPath: 'C:\\\\exports\\\\legacy.md' }),
            onRevealFile: (p) => revealed.push(p)
          });
          ctrl2.openExportModal({ sessionId: 's-open-2', sessionTitle: 'Legacy Export' });
          const sr2 = document.getElementById('ag-session-export-modal-host').shadowRoot;
          sr2.querySelector('#ag-se-submit').click();
          await new Promise((r) => setTimeout(r, 20));
          check(sr2.querySelector('#ag-se-open').hidden === true, '未传 onOpenFile 时 ag-se-open 必须保持隐藏');
          check(sr2.querySelector('#ag-se-reveal').hidden === false, '未传 onOpenFile 时 ag-se-reveal 须正常显示');
          ctrl2.dispose();
          document.body.textContent = 'PASS';
        })().catch((err) => { document.body.textContent = err.stack || String(err); });
      </script>`);
    const dom = execFileSync(browser, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
      '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=1500',
      '--dump-dom', pathToFileURL(file).href
    ], { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8 });
  }
});

test('11. 导出损坏 JSONL 计数、工具输出截断标记、fullToolOutput 完整模式与边界用例', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-export-trunc-test-'));
  try {
    // A) 混合有效与损坏 JSONL + 8,500 字符工具输出（含尾部哨兵）
    const cid = 'test-trunc-session-3001';
    const logsDir = path.join(tmpDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const sentinel = 'TRAILING_ERROR_SENTINEL_XYZ';
    const longOutput = 'X'.repeat(8500 - sentinel.length) + sentinel;
    assert.equal(longOutput.length, 8500);

    const jsonlLines = [
      JSON.stringify({
        step_index: 1,
        type: 'USER_INPUT',
        created_at: '2026-12-10T08:00:00.000Z',
        content: '<USER_REQUEST>\n分析构建日志\n</USER_REQUEST>'
      }),
      '{corrupt json line without closing brace',
      JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-10T08:00:03.000Z',
        model: 'gemini-3-pro',
        tool_calls: [{ name: 'run_command', args: { cmd: 'npm test' } }],
        content: '正在查看输出。'
      }),
      JSON.stringify({
        step_index: 3,
        type: 'GENERIC',
        created_at: '2026-12-10T08:00:05.000Z',
        content: longOutput
      }),
      'another malformed line :::',
      JSON.stringify({
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-10T08:00:08.000Z',
        model: 'gemini-3-pro',
        content: '检查完成。'
      })
    ];
    const transcriptPath = path.join(logsDir, 'transcript.jsonl');
    fs.writeFileSync(transcriptPath, jsonlLines.join('\n') + '\n', 'utf8');

    const parsed = await parseTranscriptForExportAsync(transcriptPath);
    assert.equal(parsed.skippedLines, 2);
    assert.equal(parsed.totalTurns, 1);

    const meta = await getSessionExportMetaAsync(cid, { appDataDir: tmpDir });
    assert.equal(meta.ok, true);
    assert.equal(meta.skippedLines, 2);

    // 默认截断模式：Markdown
    const mdTrunc = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md', includeTools: true },
      { appDataDir: tmpDir }
    );
    assert.equal(mdTrunc.ok, true);
    assert.equal(mdTrunc.skippedLines, 2);
    assert.equal(mdTrunc.truncatedToolOutputs, 1);
    assert.equal(mdTrunc.omittedToolOutputChars, 500);
    assert.ok(mdTrunc.content.includes('[truncated: 500 characters omitted]'));
    assert.equal(mdTrunc.content.includes(sentinel), false);
    assert.ok(mdTrunc.content.includes('已跳过 2 行损坏的 JSONL 记录'));

    // 默认截断模式：HTML
    const htmlTrunc = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'html', includeTools: true },
      { appDataDir: tmpDir }
    );
    assert.equal(htmlTrunc.ok, true);
    assert.equal(htmlTrunc.skippedLines, 2);
    assert.equal(htmlTrunc.truncatedToolOutputs, 1);
    assert.equal(htmlTrunc.omittedToolOutputChars, 500);
    assert.ok(htmlTrunc.content.includes('[truncated: 500 characters omitted]'));
    assert.equal(htmlTrunc.content.includes(sentinel), false);
    assert.ok(htmlTrunc.content.includes('已跳过 2 行损坏的 JSONL 记录'));

    // 默认截断模式：PDF (print-html)
    const pdfTrunc = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'pdf', includeTools: true },
      { appDataDir: tmpDir }
    );
    assert.equal(pdfTrunc.ok, true);
    assert.equal(pdfTrunc.skippedLines, 2);
    assert.equal(pdfTrunc.truncatedToolOutputs, 1);
    assert.equal(pdfTrunc.omittedToolOutputChars, 500);
    assert.ok(pdfTrunc.printHtml.includes('[truncated: 500 characters omitted]'));
    assert.equal(pdfTrunc.printHtml.includes(sentinel), false);

    // fullToolOutput: true 模式：Markdown 与 HTML 均保留尾部哨兵且不产生截断计数
    const mdFull = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md', includeTools: true, fullToolOutput: true },
      { appDataDir: tmpDir }
    );
    assert.equal(mdFull.ok, true);
    assert.equal(mdFull.skippedLines, 2);
    assert.equal(mdFull.truncatedToolOutputs, 0);
    assert.equal(mdFull.omittedToolOutputChars, 0);
    assert.ok(mdFull.content.includes(sentinel));
    assert.equal(mdFull.content.includes('[truncated:'), false);

    const htmlFull = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'html', includeTools: true, fullToolOutput: true },
      { appDataDir: tmpDir }
    );
    assert.equal(htmlFull.ok, true);
    assert.equal(htmlFull.skippedLines, 2);
    assert.equal(htmlFull.truncatedToolOutputs, 0);
    assert.equal(htmlFull.omittedToolOutputChars, 0);
    assert.ok(htmlFull.content.includes(sentinel));
    assert.equal(htmlFull.content.includes('[truncated:'), false);

    // maxToolOutputChars: 0 等价于不截断
    const mdZeroMax = await exportSessionTranscriptAsync(
      { conversationId: cid, format: 'md', includeTools: true, maxToolOutputChars: 0 },
      { appDataDir: tmpDir }
    );
    assert.equal(mdZeroMax.ok, true);
    assert.equal(mdZeroMax.truncatedToolOutputs, 0);
    assert.equal(mdZeroMax.omittedToolOutputChars, 0);
    assert.ok(mdZeroMax.content.includes(sentinel));

    // B) 全部行损坏时仍返回 EMPTY_SESSION，并附带 skippedLines
    const corruptCid = 'test-all-corrupt-3002';
    const corruptLogsDir = path.join(tmpDir, 'brain', corruptCid, '.system_generated', 'logs');
    fs.mkdirSync(corruptLogsDir, { recursive: true });
    fs.writeFileSync(
      path.join(corruptLogsDir, 'transcript.jsonl'),
      '{bad1\n{bad2\nnot-json\n',
      'utf8'
    );
    const emptyRes = await exportSessionTranscriptAsync(
      { conversationId: corruptCid, format: 'md' },
      { appDataDir: tmpDir }
    );
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.code, 'EMPTY_SESSION');
    assert.equal(emptyRes.skippedLines, 3);

    // C) 合法 JSONL 且输出 <= 8000 字符时无警告且计数为 0
    const validCid = 'test-valid-short-3003';
    const validLogsDir = path.join(tmpDir, 'brain', validCid, '.system_generated', 'logs');
    fs.mkdirSync(validLogsDir, { recursive: true });
    fs.writeFileSync(
      path.join(validLogsDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '<USER_REQUEST>\n短输出测试\n</USER_REQUEST>' }),
        JSON.stringify({ step_index: 2, type: 'GENERIC', content: 'A'.repeat(8000) }),
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', content: '完成' })
      ].join('\n') + '\n',
      'utf8'
    );
    const validRes = await exportSessionTranscriptAsync(
      { conversationId: validCid, format: 'md', includeTools: true },
      { appDataDir: tmpDir }
    );
    assert.equal(validRes.ok, true);
    assert.equal(validRes.skippedLines, 0);
    assert.equal(validRes.truncatedToolOutputs, 0);
    assert.equal(validRes.omittedToolOutputChars, 0);
    assert.equal(validRes.content.includes('解析警告'), false);
    assert.equal(validRes.content.includes('[truncated:'), false);

    // D) formatExportToolOutput 边界用例：null、非字符串、精确 8000 边界、代理对边界
    assert.deepEqual(formatExportToolOutput(null), { text: '', truncated: false, omittedChars: 0, originalLength: 0 });
    assert.deepEqual(formatExportToolOutput(undefined), { text: '', truncated: false, omittedChars: 0, originalLength: 0 });
    assert.equal(formatExportToolOutput(12345).text, '12345');
    assert.equal(formatExportToolOutput({ ok: true }).truncated, false);
    assert.equal(formatExportToolOutput('B'.repeat(8000)).truncated, false);

    const emojiAtBoundary = 'C'.repeat(7999) + '😀' + 'D'.repeat(50);
    const emojiFmt = formatExportToolOutput(emojiAtBoundary, 8000);
    assert.equal(emojiFmt.truncated, true);
    assert.equal(emojiFmt.omittedChars, 52);
    assert.ok(emojiFmt.text.startsWith('C'.repeat(7999) + '\n... [truncated: 52 characters omitted]'));
    // 确保截断前缀不含孤立高代理码元
    const prefixPart = emojiFmt.text.split('\n... [truncated:')[0];
    const lastCodeUnit = prefixPart.charCodeAt(prefixPart.length - 1);
    assert.equal(lastCodeUnit >= 0xD800 && lastCodeUnit <= 0xDBFF, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
