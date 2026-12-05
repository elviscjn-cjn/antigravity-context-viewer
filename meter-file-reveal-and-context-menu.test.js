'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  parseLocalFileTarget,
  inspectRevealTarget,
  revealLocalFileInManager
} = require('./meter-file-reveal');
const AGContextMenuHub = require('./src/renderer/context-menu-hub.js');

test('1. parseLocalFileTarget 正确解码中文空格、剥离 #L 行号与 :行:列，拒绝非本地协议与危险字符', () => {
  const r1 = parseLocalFileTarget('file:///d:/project/%E4%B8%AD%E6%96%87%20目录/test.js#L10-L20', { platform: 'win32' });
  assert.equal(r1.ok, true);
  assert.equal(r1.localPath, 'D:\\project\\中文 目录\\test.js');
  assert.equal(r1.anchor, '#L10-L20');

  const r1b = parseLocalFileTarget('file:///d%3A/repo/meter-core.js#L15-L28', { platform: 'win32' });
  assert.equal(r1b.ok, true);
  assert.equal(r1b.localPath, 'D:\\repo\\meter-core.js');
  assert.equal(r1b.anchor, '#L15-L28');

  const r2 = parseLocalFileTarget('c:/Users/demo/app.ts:42:8', { platform: 'win32' });
  assert.equal(r2.ok, true);
  assert.equal(r2.localPath, 'C:\\Users\\demo\\app.ts');

  const r3 = parseLocalFileTarget('file:///Users/alice/my%20repo/readme.md#L5', { platform: 'darwin' });
  assert.equal(r3.ok, true);
  assert.equal(r3.localPath, '/Users/alice/my repo/readme.md');

  assert.equal(parseLocalFileTarget('https://example.com/a.js').ok, false);
  assert.equal(parseLocalFileTarget('javascript:alert(1)').ok, false);
  assert.equal(parseLocalFileTarget('D:\\foo\\bad"quote.exe', { platform: 'win32' }).ok, false);
  assert.equal(parseLocalFileTarget('D:\\foo\ncalc.exe', { platform: 'win32' }).ok, false);
});

test('2. revealLocalFileInManager 安全参数数组定位、可执行文件仅选中不执行、已删除回退父目录、父目录不存在报错', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-reveal-test-'));
  try {
    const normalFile = path.join(tmpDir, '中文 空格.txt');
    const exeFile = path.join(tmpDir, 'tool.bat');
    fs.writeFileSync(normalFile, 'hello', 'utf8');
    fs.writeFileSync(exeFile, '@echo off', 'utf8');

    const spawnCalls = [];
    const fakeSpawn = (cmd, args, opts) => {
      spawnCalls.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    };

    // 1) 普通含中文空格文件 + #L 行号（Windows explorer /select 参数数组，shell: false）
    const uri1 = `file:///${normalFile.replace(/\\/g, '/').replace(/ /g, '%20')}#L1-L5`;
    const res1 = revealLocalFileInManager(encodeURI(`file:///${normalFile.replace(/\\/g, '/')}`) + '#L1-L5', {
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.status, 'file_revealed');
    assert.equal(spawnCalls[0].cmd, 'explorer.exe');
    assert.equal(spawnCalls[0].opts.shell, false);
    assert.equal(spawnCalls[0].args[0], `/select,"${normalFile}"`);

    // 2) 可执行文件 .bat 仅定位选中（绝不直接执行）
    const resExe = revealLocalFileInManager(exeFile, {
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(resExe.ok, true);
    assert.equal(spawnCalls[1].cmd, 'explorer.exe');
    assert.ok(spawnCalls[1].args[0].startsWith('/select,'));

    // 3) 优先走 Electron shell.showItemInFolder
    const shown = [];
    const resElectron = revealLocalFileInManager(normalFile, {
      platform: 'win32',
      electronShell: { showItemInFolder: (p) => shown.push(p) }
    });
    assert.equal(resElectron.ok, true);
    assert.equal(resElectron.method, 'electron-shell');
    assert.equal(shown[0], normalFile);

    // 4) 已删除文件但父目录存在 -> 打开父目录并提示 parent_opened
    const deletedFile = path.join(tmpDir, 'deleted-file.md');
    const resDeleted = revealLocalFileInManager(deletedFile, {
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(resDeleted.ok, true);
    assert.equal(resDeleted.status, 'parent_opened');
    assert.equal(resDeleted.missingTarget, true);
    assert.equal(resDeleted.openedPath, tmpDir);
    assert.deepEqual(spawnCalls[2].args, [tmpDir]);

    // 5) 父目录也不存在 -> 返回 not_found
    const missingBoth = path.join(tmpDir, 'no-such-dir', 'missing.md');
    const resMissing = revealLocalFileInManager(missingBoth, {
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(resMissing.ok, false);
    assert.equal(resMissing.status, 'not_found');

    // 6) macOS 使用 open -R 参数数组
    const macCalls = [];
    const macRes = revealLocalFileInManager(normalFile, {
      platform: 'darwin',
      fs: { statSync: () => ({ isDirectory: () => false }) },
      spawnProcess: (cmd, args, opts) => { macCalls.push({ cmd, args, opts }); return { on() {}, unref() {} }; }
    });
    assert.equal(macRes.ok, true);
    assert.equal(macCalls[0].cmd, 'open');
    assert.equal(macCalls[0].args[0], '-R');
    assert.equal(macCalls[0].opts.shell, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. context-menu-hub 精准识别对话区文件链接且不干扰网页链接、图片、代码块与普通文本', () => {
  const makeNode = ({ tag = 'span', attrs = {}, parent = null, text = '' } = {}) => {
    const node = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      parentElement: parent,
      textContent: text,
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      closest(sel) {
        let cur = this;
        const parts = sel.split(',').map((s) => s.trim());
        while (cur) {
          for (const p of parts) {
            if (p === cur.tagName.toLowerCase()) return cur;
            const attrEq = p.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (attrEq && cur.getAttribute(attrEq[1]) === attrEq[2]) return cur;
            const attrStarts = p.match(/^(?:([a-z]+))?\[([^=\]]+)\^="([^"]+)"\]$/);
            if (attrStarts) {
              const [, tName, aName, prefix] = attrStarts;
              if ((!tName || cur.tagName.toLowerCase() === tName) && String(cur.getAttribute(aName) || '').startsWith(prefix)) {
                return cur;
              }
            }
            const attrHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
            if (attrHas) {
              const [, tName, aName] = attrHas;
              if ((!tName || cur.tagName.toLowerCase() === tName) && cur.getAttribute(aName) != null) return cur;
            }
          }
          cur = cur.parentElement;
        }
        return null;
      }
    };
    return node;
  };

  const agentResp = makeNode({ tag: 'div', attrs: { 'data-testid': 'agent-response' } });
  const fileLink = makeNode({ tag: 'a', attrs: { href: 'file:///d:/repo/a.js#L10' }, parent: agentResp, text: 'a.js' });
  const webLink = makeNode({ tag: 'a', attrs: { href: 'https://github.com/test' }, parent: agentResp, text: 'GitHub' });
  const imgNode = makeNode({ tag: 'img', attrs: { src: 'data:image/png;base64,xx' }, parent: agentResp });
  const preNode = makeNode({ tag: 'pre', parent: agentResp });
  const codeLink = makeNode({ tag: 'a', attrs: { href: 'file:///d:/repo/in-pre.js' }, parent: preNode });
  const preCodePath = makeNode({ tag: 'code', parent: preNode, text: 'D:\\repo\\inside-pre.js' });
  const inlineCodePath = makeNode({ tag: 'code', parent: agentResp, text: 'D:\\repo\\inline-path.js' });
  const mdRoot = makeNode({ tag: 'div', attrs: { 'data-markdown-root': 'true' } });
  const mdFileLink = makeNode({ tag: 'a', attrs: { href: 'file:///Users/demo/project/app.ts#L5' }, parent: mdRoot, text: 'app.ts' });
  const plainSpan = makeNode({ tag: 'span', parent: agentResp, text: '普通回复文本' });

  const hitFile = AGContextMenuHub.extractLocalFileTargetFromEvent(fileLink);
  assert.ok(hitFile);
  assert.equal(hitFile.rawUri, 'file:///d:/repo/a.js#L10');

  const hitInlineCode = AGContextMenuHub.extractLocalFileTargetFromEvent(inlineCodePath);
  assert.ok(hitInlineCode);
  assert.equal(hitInlineCode.rawUri, 'D:\\repo\\inline-path.js');

  const hitMdLink = AGContextMenuHub.extractLocalFileTargetFromEvent(mdFileLink);
  assert.ok(hitMdLink);
  assert.equal(hitMdLink.rawUri, 'file:///Users/demo/project/app.ts#L5');

  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(webLink), null);
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(imgNode), null);
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(codeLink), null);
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(preCodePath), null);
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(plainSpan), null);

  // 解码复制路径
  assert.equal(
    AGContextMenuHub.decodeLocalPathForCopy('file:///d:/my%20dir/%E4%B8%AD%E6%96%87.md#L10-L20', 'win32'),
    'D:\\my dir\\中文.md'
  );

  // 校验所有三语文案不含括号
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    for (const [k, v] of Object.entries(AGContextMenuHub.CONTEXT_MENU_I18N[lang])) {
      assert.equal(/[()（）]/.test(v), false, `context-menu-hub ${lang}.${k} 不得包含括号: ${v}`);
    }
  }
});
