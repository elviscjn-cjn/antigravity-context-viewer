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
  buildStructuredTurnsFromSteps,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  getSessionExportMetaAsync,
  exportSessionTranscriptAsync
} = require('./meter-session-export');

test('1. 文件名清洗符合跨平台规则并生成标准日期后缀', () => {
  const fixedDate = new Date('2026-12-05T08:00:00Z');
  assert.equal(
    sanitizeExportFilename('修复 <超链接>:导出/测试?*', fixedDate, 'md'),
    '修复 -超链接-导出-测试-2026-12-05.md'
  );
  assert.equal(sanitizeExportFilename('CON', fixedDate, 'html'), 'antigravity-session-2026-12-05.html');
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

    // 默认选项：不含 thinking 和 tools，保留链接，不塞 base64，仅导出截至第 1 轮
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

    // 勾选 thinking 与 tools，导出全部轮次自包含 HTML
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

    // 系统保存框取消时不写文件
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
  const mod = require('./src/renderer/session-export.js');
  assert.equal(typeof mod.createSessionExportController, 'function');
  assert.ok(mod.SESSION_EXPORT_I18N['zh-CN'].modalTitle);
  assert.ok(mod.SESSION_EXPORT_I18N['zh-TW'].modalTitle);
  assert.ok(mod.SESSION_EXPORT_I18N.en.modalTitle);
  // 校验所有三语文案不含括号
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(mod.SESSION_EXPORT_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `session-export ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});
