'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isolateTestProfile, isolatedIdeOptions } = require('./isolated-profile');
const bridgeProfile = isolateTestProfile();

const {
  parseLocalFileTarget,
  inspectRevealTarget,
  revealLocalFileInManager
} = require('../lib/meter-file-reveal');
const AGContextMenuHub = require('../src/renderer/context-menu-hub.js');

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
      fs: { lstatSync: () => ({ isSymbolicLink: () => false }), realpathSync: p => p, statSync: () => ({ isDirectory: () => false }) },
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

test('2b. Windows Native Sidecar 无 Electron shell 环境定位文件时 explorer.exe 显式启用 windowsHide: false 防止窗口隐藏', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-reveal-win-visible-'));
  try {
    const targetFile = path.join(tmpDir, '中文 空格 report.md');
    fs.writeFileSync(targetFile, '# hello\n', 'utf8');

    const spawnCalls = [];
    const asyncFakeSpawn = (cmd, args, opts) => {
      spawnCalls.push({ cmd, args, opts: { ...opts } });
      return {
        once(event, handler) {
          if (event === 'spawn') queueMicrotask(handler);
        },
        unref() {}
      };
    };

    const resFile = await revealLocalFileInManager(targetFile, {
      platform: 'win32',
      electronShell: null,
      spawnProcess: asyncFakeSpawn
    });
    assert.equal(resFile.ok, true);
    assert.equal(resFile.method, 'spawn');
    assert.equal(resFile.status, 'file_revealed');
    assert.equal(spawnCalls.length, 1);
    assert.equal(spawnCalls[0].cmd, 'explorer.exe');
    assert.deepEqual(spawnCalls[0].args, [`/select,"${targetFile}"`]);
    assert.equal(spawnCalls[0].opts.windowsHide, false);
    assert.equal(spawnCalls[0].opts.shell, false);
    assert.equal(spawnCalls[0].opts.detached, true);
    assert.equal(spawnCalls[0].opts.stdio, 'ignore');
    assert.equal(spawnCalls[0].opts.windowsVerbatimArguments, true);

    const resDir = await revealLocalFileInManager(tmpDir, {
      platform: 'win32',
      electronShell: {},
      spawnProcess: asyncFakeSpawn
    });
    assert.equal(resDir.ok, true);
    assert.equal(resDir.method, 'spawn');
    assert.equal(resDir.status, 'directory_opened');
    assert.equal(spawnCalls.length, 2);
    assert.equal(spawnCalls[1].cmd, 'explorer.exe');
    assert.deepEqual(spawnCalls[1].args, [tmpDir]);
    assert.equal(spawnCalls[1].opts.windowsHide, false);
    assert.equal(spawnCalls[1].opts.shell, false);
    assert.equal(spawnCalls[1].opts.detached, true);
    assert.equal(spawnCalls[1].opts.stdio, 'ignore');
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

test('4. sidebarContextMenuMode 支持增强模式、兼容模式与原始模式三种行为', () => {
  assert.equal(AGContextMenuHub.normalizeSidebarContextMenuMode('enhanced'), 'enhanced');
  assert.equal(AGContextMenuHub.normalizeSidebarContextMenuMode('compat'), 'compat');
  assert.equal(AGContextMenuHub.normalizeSidebarContextMenuMode('native'), 'native');
  assert.equal(AGContextMenuHub.normalizeSidebarContextMenuMode('invalid'), 'enhanced');
  assert.equal(AGContextMenuHub.normalizeSidebarContextMenuMode(undefined, false), 'native');

  function createFakeDom() {
    const docListeners = new Map();
    const headChildren = [];
    const bodyChildren = [];
    const observers = [];

    function makeEl(tag, initialAttrs = {}) {
      const attrs = { ...initialAttrs };
      const listeners = new Map();
      const children = [];
      const el = {
        nodeType: 1,
        tagName: String(tag || 'div').toUpperCase(),
        id: '',
        className: '',
        style: {},
        textContent: '',
        parentElement: null,
        children,
        get isConnected() {
          let cur = this;
          while (cur) {
            if (cur === doc.body || cur === doc.head) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        set innerHTML(val) {
          this._innerHTML = String(val || '');
          children.length = 0;
          if (this._innerHTML.includes('ag-cm-item-label') || this._innerHTML.includes('ag-cm-compat-item-label')) {
            const lbl = makeEl('span');
            lbl.className = this._innerHTML.includes('ag-cm-compat-item-label') ? 'ag-cm-compat-item-label' : 'ag-cm-item-label';
            lbl.parentElement = this;
            children.push(lbl);
          }
        },
        get innerHTML() {
          return this._innerHTML || '';
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
        appendChild(child) {
          child.parentElement = this;
          children.push(child);
          for (const obs of observers) {
            if (obs.active) obs.cb();
          }
          return child;
        },
        remove() {
          if (this.parentElement && Array.isArray(this.parentElement.children)) {
            const idx = this.parentElement.children.indexOf(this);
            if (idx >= 0) this.parentElement.children.splice(idx, 1);
          }
          this.parentElement = null;
        },
        contains(target) {
          let cur = target;
          while (cur) {
            if (cur === this) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        attachShadow() {
          const sr = makeEl('shadow-root');
          sr.parentElement = this;
          this.shadowRoot = sr;
          return sr;
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
          const arr = listeners.get(type);
          if (!arr) return;
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        },
        click() {
          for (const fn of (listeners.get('click') || [])) {
            fn({ target: this, preventDefault() {}, stopPropagation() {} });
          }
        },
        trigger(type, ev = {}) {
          for (const fn of (listeners.get(type) || [])) {
            fn({ target: this, preventDefault() {}, stopPropagation() {}, ...ev });
          }
        },
        getBoundingClientRect() {
          return { left: 100, right: 280, top: 80, bottom: 200, width: 180, height: 120 };
        },
        closest(sel) {
          const parts = sel.split(',').map((s) => s.trim());
          let cur = this;
          while (cur) {
            for (const p of parts) {
              if (matchesSelector(cur, p)) return cur;
            }
            cur = cur.parentElement;
          }
          return null;
        },
        querySelector(sel) {
          return this.querySelectorAll(sel)[0] || null;
        },
        querySelectorAll(sel) {
          const parts = sel.split(',').map((s) => s.trim());
          const out = [];
          const walk = (node) => {
            for (const ch of (node.children || [])) {
              if (parts.some((p) => matchesSelector(ch, p))) out.push(ch);
              walk(ch);
            }
          };
          walk(this);
          return out;
        }
      };
      return el;
    }

    function matchesSelector(node, sel) {
      if (!node || !sel) return false;
      if (sel.startsWith('.')) {
        return String(node.className || '').split(/\s+/).includes(sel.slice(1));
      }
      const attrEq = sel.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
      if (attrEq) {
        const [, tag, k, v] = attrEq;
        return (!tag || node.tagName.toLowerCase() === tag) && node.getAttribute(k) === v;
      }
      const attrHas = sel.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
      if (attrHas) {
        const [, tag, k] = attrHas;
        return (!tag || node.tagName.toLowerCase() === tag) && node.getAttribute(k) != null;
      }
      return node.tagName.toLowerCase() === sel.toLowerCase();
    }

    class FakeMutationObserver {
      constructor(cb) { this.cb = cb; this.active = false; observers.push(this); }
      observe() { this.active = true; }
      disconnect() { this.active = false; }
    }

    const head = makeEl('head');
    const body = makeEl('body');
    const doc = {
      head,
      body,
      documentElement: body,
      createElement: (tag) => makeEl(tag),
      getElementById: (id) => [...head.children, ...body.children].find((n) => n.id === id) || null,
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = docListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent() { return true; },
      fireContextMenu(target) {
        let prevented = false;
        let stopped = false;
        const ev = {
          target,
          clientX: 120,
          clientY: 160,
          preventDefault() { prevented = true; },
          stopPropagation() { stopped = true; }
        };
        for (const fn of (docListeners.get('contextmenu') || [])) fn(ev);
        return { prevented, stopped };
      }
    };
    const win = { innerWidth: 1280, innerHeight: 800, MutationObserver: FakeMutationObserver, addEventListener() {}, removeEventListener() {} };
    return { doc, win, makeEl };
  }

  const { doc, win, makeEl } = createFakeDom();
  const sidebarRow = makeEl('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': 'sess-001' });
  const titleSpan = makeEl('span', { 'data-testid': 'conversation-title' });
  titleSpan.textContent = '测试会话';
  sidebarRow.appendChild(titleSpan);
  doc.body.appendChild(sidebarRow);

  const exportedCalls = [];
  const statusCalls = [];
  const clearCalls = [];
  const stagedPayloads = [];
  let actionListener = null;

  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    sidebarContextMenuMode: 'enhanced',
    onStageNativeContextMenu: (p) => stagedPayloads.push(p),
    onSubscribeNativeContextMenuAction: (cb) => {
      actionListener = cb;
      return () => { actionListener = null; };
    },
    onExportSession: (info) => exportedCalls.push(info),
    onSetSessionStatus: (sid, st) => statusCalls.push({ sid, st }),
    onClearSessionStatus: (sid) => clearCalls.push(sid)
  });
  hub.start();

  // 1) 增强模式：拦截右键并弹出插件菜单
  const rEnhanced = doc.fireContextMenu(titleSpan);
  assert.equal(rEnhanced.prevented, true);
  assert.equal(rEnhanced.stopped, true);
  assert.equal(hub.isMenuOpen(), true);
  assert.equal(stagedPayloads.length, 0);
  hub.closeMenu();

  // 2) 原始模式：完全放行原生右键，不弹插件菜单也不向主进程暂存任何追加项
  hub.setConfig({ sidebarContextMenuMode: 'native' });
  assert.equal(hub.getSidebarContextMenuMode(), 'native');
  const rNative = doc.fireContextMenu(titleSpan);
  assert.equal(rNative.prevented, false);
  assert.equal(rNative.stopped, false);
  assert.equal(hub.isMenuOpen(), false);
  assert.equal(stagedPayloads.length, 0);

  // 3) 兼容模式：放行原生右键，并向主进程暂存「设置状态」原生悬停子菜单与「导出会话」供原生 OS 菜单合并
  hub.setConfig({ sidebarContextMenuMode: 'compat' });
  assert.equal(hub.getSidebarContextMenuMode(), 'compat');
  const rCompat = doc.fireContextMenu(titleSpan);
  assert.equal(rCompat.prevented, false);
  assert.equal(rCompat.stopped, false);
  assert.equal(hub.isMenuOpen(), false);
  assert.equal(stagedPayloads.length, 1);
  assert.equal(stagedPayloads[0].sessionId, 'sess-001');
  assert.equal(stagedPayloads[0].sessionTitle, '测试会话');
  assert.equal(stagedPayloads[0].x, 120);
  assert.equal(stagedPayloads[0].y, 160);
  assert.equal(stagedPayloads[0].items.length, 3);
  assert.equal(stagedPayloads[0].items[0].type, 'separator');
  assert.equal(stagedPayloads[0].items[1].id, '__ag_cm_status_menu__');
  assert.equal(stagedPayloads[0].items[1].type, 'submenu');
  assert.ok(Array.isArray(stagedPayloads[0].items[1].submenu));
  assert.ok(stagedPayloads[0].items[1].submenu.some((i) => i.id === '__ag_cm_status__:in_progress' && i.type === 'radio'));
  assert.ok(stagedPayloads[0].items[1].submenu.some((i) => i.id === '__ag_cm_status_clear__'));
  assert.equal(stagedPayloads[0].items[2].id, '__ag_cm_export__');

  // 模拟主进程回传直接点击原生子菜单项（无需二次弹窗）
  assert.equal(typeof actionListener, 'function');
  actionListener({ actionId: '__ag_cm_status__:in_progress', sessionId: 'sess-001', sessionTitle: '测试会话' });
  assert.equal(hub.isMenuOpen(), false);
  assert.deepEqual(statusCalls, [{ sid: 'sess-001', st: 'in_progress' }]);

  actionListener({ actionId: '__ag_cm_status_clear__', sessionId: 'sess-001', sessionTitle: '测试会话' });
  assert.equal(hub.isMenuOpen(), false);
  assert.deepEqual(clearCalls, ['sess-001']);

  actionListener({ actionId: '__ag_cm_export__', sessionId: 'sess-001', sessionTitle: '测试会话' });
  assert.deepEqual(exportedCalls, [{ sessionId: 'sess-001', sessionTitle: '测试会话' }]);

  hub.dispose();
});

test('4b. meter-main installNativeContextMenuAugmentHook 在主进程合并原生 OS 菜单并正确分流原生项与插件项', async () => {
  const { installNativeContextMenuAugmentHook } = require('../lib/meter-main');
  const handlers = new Map();
  const listeners = new Map();
  const fakeIpcMain = {
    _invokeHandlers: handlers,
    handle(ch, fn) { handlers.set(ch, fn); },
    removeHandler(ch) { handlers.delete(ch); },
    on(ch, fn) { listeners.set(ch, fn); }
  };

  // 先模拟宿主已注册 window:show-context-menu
  const receivedMenus = [];
  let nextSelection = null;
  fakeIpcMain.handle('window:show-context-menu', async (_ev, items) => {
    receivedMenus.push(items);
    return nextSelection;
  });

  installNativeContextMenuAugmentHook(fakeIpcMain);

  const sentToRenderer = [];
  const fakeEvent = {
    sender: {
      id: 42,
      send(ch, payload) { sentToRenderer.push({ ch, payload }); }
    }
  };
  const nativeItems = [
    { id: 'select-multiple', label: 'Select multiple' },
    { id: 'delete', label: 'Delete' }
  ];
  const stagedItems = [
    { type: 'separator' },
    {
      id: '__ag_cm_status_menu__',
      label: '设置状态',
      type: 'submenu',
      submenu: [{ id: '__ag_cm_status__:in_progress', label: '进行中', type: 'radio', checked: false }]
    },
    { id: '__ag_cm_export__', label: '导出会话', type: 'normal' }
  ];

  // 1) 暂存后点击插件子菜单项 -> 合并到原生菜单，返回 null 给宿主并通知渲染层
  listeners.get('context-meter:stage-native-context-menu')(fakeEvent, {
    sessionId: 'sess-abc',
    sessionTitle: 'Demo',
    x: 150,
    y: 220,
    items: stagedItems
  });
  nextSelection = '__ag_cm_status__:in_progress';
  const res1 = await handlers.get('window:show-context-menu')(fakeEvent, nativeItems);
  assert.equal(res1, null);
  assert.equal(receivedMenus[0].length, 5);
  assert.equal(receivedMenus[0][0].id, 'select-multiple');
  assert.equal(receivedMenus[0][3].id, '__ag_cm_status_menu__');
  assert.equal(receivedMenus[0][3].type, 'submenu');
  assert.equal(receivedMenus[0][4].id, '__ag_cm_export__');
  assert.deepEqual(sentToRenderer, [{
    ch: 'context-meter:native-context-menu-action',
    payload: { actionId: '__ag_cm_status__:in_progress', sessionId: 'sess-abc', sessionTitle: 'Demo', x: 150, y: 220 }
  }]);

  // 2) 一次性消费：下次无暂存时原样透传原生菜单，不污染其他右键
  nextSelection = 'select-multiple';
  const res2 = await handlers.get('window:show-context-menu')(fakeEvent, nativeItems);
  assert.equal(res2, 'select-multiple');
  assert.equal(receivedMenus[1].length, 2);
});

test('5. sidebarContextMenuMode 持久化读写与会话设置页三段切换栏接线完整', () => {
  const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidebar-ctx-mode-'));
  try {
    const initial = getPluginSettings({ agDir: tmpDir });
    assert.equal(initial.sidebarContextMenuMode, 'enhanced');

    assert.equal(savePluginSettings({ sidebarContextMenuMode: 'compat' }, { agDir: tmpDir }).ok, true);
    assert.equal(getPluginSettings({ agDir: tmpDir }).sidebarContextMenuMode, 'compat');

    assert.equal(savePluginSettings({ sidebarContextMenuMode: 'native' }, { agDir: tmpDir }).ok, true);
    assert.equal(getPluginSettings({ agDir: tmpDir }).sidebarContextMenuMode, 'native');

    const persisted = JSON.parse(fs.readFileSync(path.join(tmpDir, 'custom_plan_v1.json'), 'utf8'));
    assert.equal(persisted.uiPreferences.sidebarContextMenuMode, 'native');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(settingsUiSrc, /data-ag-ns-seg="sidebarContextMenuMode"/);
  assert.match(settingsUiSrc, /id="ag-ns-btn-sidebar-ctx-enhanced"/);
  assert.match(settingsUiSrc, /id="ag-ns-btn-sidebar-ctx-compat"/);
  assert.match(settingsUiSrc, /id="ag-ns-btn-sidebar-ctx-native"/);
});

test('6. 插件版无主进程 IPC 时停用兼容模式并安全回退增强菜单，zh-CN Fork 词条与 Git 分支无歧义', () => {
  const AGContextMenuHub = require('../src/renderer/context-menu-hub');
  assert.equal(AGContextMenuHub.isNativeContextMenuCompatSupported({}, {}), false);
  assert.equal(
    AGContextMenuHub.isNativeContextMenuCompatSupported(
      { contextMeterAPI: { stageNativeContextMenu() {}, onNativeContextMenuAction() {} } },
      {}
    ),
    true
  );

  // 无 stageNativeContextMenu 时，即使配置为 compat，右键侧栏也安全回退到增强菜单而非无响应
  const docListeners = new Map();
  function makeEl(tag, attrs = {}) {
    const el = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      attributes: { ...attrs },
      style: {},
      children: [],
      parentElement: null,
      textContent: '',
      innerHTML: '',
      isConnected: true,
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
      remove() { this.isConnected = false; },
      addEventListener() {},
      removeEventListener() {},
      attachShadow() {
        const sr = makeEl('shadow-root');
        this.shadowRoot = sr;
        return sr;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel.includes('conversation-row-sidebar') && cur.getAttribute('data-testid') === 'conversation-row-sidebar') return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        for (const ch of this.children) {
          if (sel.includes('ag-cm-item-label')) return makeEl('span');
          if (sel.includes('conversation-title') && ch.getAttribute('data-testid') === 'conversation-title') return ch;
        }
        return sel.includes('ag-cm-item-label') ? makeEl('span') : null;
      }
    };
    return el;
  }
  const body = makeEl('body');
  const row = makeEl('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': 'sess-plugin' });
  const title = makeEl('span', { 'data-testid': 'conversation-title' });
  title.textContent = 'Plugin Mode Session';
  row.appendChild(title);
  body.appendChild(row);
  const doc = {
    body,
    documentElement: body,
    createElement: (tag) => makeEl(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  };
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    sidebarContextMenuMode: 'compat'
  });
  hub.start();
  let prevented = false;
  let stopped = false;
  for (const fn of (docListeners.get('contextmenu') || [])) {
    fn({
      target: title,
      clientX: 100,
      clientY: 120,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; }
    });
  }
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(hub.isMenuOpen(), true);
  hub.dispose();

  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(settingsUiSrc, /sidebarContextMenuCompatUnsupportedDesc/);
  assert.match(settingsUiSrc, /compatModeBtn\.disabled\s*=\s*!compatSupported/);

  const zhDict = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', 'zh-CN.json'), 'utf8'));
  assert.equal(zhDict.exact['Fork'], '分支会话');
  assert.equal(zhDict.exact['Fork Conversation'], '创建分支会话');
  assert.equal(zhDict.exact['Fork in New Branch'], '在新分支中创建分支会话');
  assert.equal(zhDict.exact['Fork in new branch'], '在新分支中创建分支会话');
});

test('7. 三级安全打开策略：可执行禁默认打开、脚本强制纯文本打开、打开方式自担风险、软链双校验、双后缀/空格点/ADS/UNC 拦截', async () => {
  const {
    isUncPath,
    extractNormalizedExtension,
    classifyLocalFileOpenPolicy,
    openLocalFileSafe
  } = require('../lib/meter-file-reveal');

  // 1) 后缀提取防绕过（双后缀、尾部空格与点、大小写）
  assert.equal(extractNormalizedExtension('C:\\tmp\\report.pdf.EXE', 'win32'), '.exe');
  assert.equal(extractNormalizedExtension('C:\\tmp\\script.bat . . ', 'win32'), '.bat');
  assert.equal(extractNormalizedExtension('C:\\tmp\\payload.exe   .', 'win32'), '.exe');
  assert.equal(isUncPath('\\\\evil-server\\share\\doc.pdf'), true);
  assert.equal(isUncPath('file:////evil-server/share/doc.pdf'), true);
  assert.equal(isUncPath('file://evil-server/share/doc.pdf'), true);
  assert.equal(isUncPath('C:\\Users\\demo\\doc.pdf'), false);

  // NTFS Alternate Data Stream 拦截
  assert.equal(parseLocalFileTarget('C:\\dir\\safe.txt:evil.exe', { platform: 'win32' }).ok, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-safe-open-'));
  try {
    const exeFile = path.join(tmpDir, 'report.pdf.exe');
    const ps1File = path.join(tmpDir, 'deploy.ps1');
    const shFile = path.join(tmpDir, 'build.sh');
    const pdfFile = path.join(tmpDir, 'spec.pdf');
    const htmlFile = path.join(tmpDir, 'demo.html');
    const noExtFile = path.join(tmpDir, 'Makefile');
    fs.writeFileSync(exeFile, 'MZ', 'utf8');
    fs.writeFileSync(ps1File, 'Write-Host 1', 'utf8');
    fs.writeFileSync(shFile, '#!/bin/sh\necho hi\n', 'utf8');
    fs.writeFileSync(pdfFile, '%PDF-1.4', 'utf8');
    fs.writeFileSync(htmlFile, '<!doctype html><h1>ok</h1>', 'utf8');
    fs.writeFileSync(noExtFile, 'all:\n\techo ok\n', 'utf8');

    const spawnCalls = [];
    const shellOpenPaths = [];
    const shellExternalUrls = [];
    const fakeSpawn = (cmd, args, opts) => {
      spawnCalls.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    };
    const fakeShell = {
      openPath: async (p) => { shellOpenPaths.push(p); return ''; },
      openExternal: async (u) => { shellExternalUrls.push(u); },
      showItemInFolder: () => {}
    };

    // Tier 1: 二进制可执行默认打开强拒 executable_blocked，绝不调 openPath / spawn
    const rExeDefault = await openLocalFileSafe(exeFile, {
      mode: 'default',
      platform: 'win32',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(rExeDefault.ok, false);
    assert.equal(rExeDefault.status, 'executable_blocked');
    assert.equal(rExeDefault.policy.tier, 'blocked_binary');
    assert.equal(shellOpenPaths.length, 0);
    assert.equal(spawnCalls.length, 0);

    // Tier 1: open_with 允许唤起 Windows OpenAs_RunDLL（零 shell 拼接）
    const rExeOpenWith = await openLocalFileSafe(exeFile, {
      mode: 'open_with',
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(rExeOpenWith.ok, true);
    assert.equal(rExeOpenWith.status, 'open_with_invoked');
    assert.equal(spawnCalls[0].cmd, 'rundll32.exe');
    assert.equal(spawnCalls[0].args[0], 'shell32.dll,OpenAs_RunDLL');
    assert.equal(spawnCalls[0].opts.shell, false);

    // Tier 2: .ps1 在 Windows 下强制降级 notepad.exe，绝不走 shell.openPath
    const rPs1Win = await openLocalFileSafe(ps1File, {
      mode: 'default',
      platform: 'win32',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(rPs1Win.ok, true);
    assert.equal(rPs1Win.status, 'opened_as_text');
    assert.equal(rPs1Win.policy.safeTextFallback, true);
    assert.equal(spawnCalls[1].cmd, 'notepad.exe');
    assert.equal(spawnCalls[1].opts.shell, false);
    assert.equal(shellOpenPaths.length, 0, '脚本文本绝不可调用 shell.openPath');

    // Tier 2: .sh 在 macOS 下强制走 open -t，绝不直接 open
    const rShMac = await openLocalFileSafe(shFile, {
      mode: 'default',
      platform: 'darwin',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(rShMac.ok, true);
    assert.equal(rShMac.status, 'opened_as_text');
    assert.equal(spawnCalls[2].cmd, 'open');
    assert.equal(spawnCalls[2].args[0], '-t');
    assert.equal(spawnCalls[2].opts.shell, false);

    // Tier 2: 无后缀文本文件（Makefile）按安全纯文本打开
    const rNoExt = await openLocalFileSafe(noExtFile, {
      mode: 'default',
      platform: 'win32',
      spawnProcess: fakeSpawn
    });
    assert.equal(rNoExt.ok, true);
    assert.equal(rNoExt.status, 'opened_as_text');

    // Tier 3: 普通文档 .pdf 走 shell.openPath
    const rPdf = await openLocalFileSafe(pdfFile, {
      mode: 'default',
      platform: 'win32',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(rPdf.ok, true);
    assert.equal(rPdf.status, 'file_opened');
    assert.equal(shellOpenPaths.length, 1);

    // Tier 3: 本地 .html 支持 browser_html 模式直达外部浏览器
    const rHtml = await openLocalFileSafe(htmlFile, {
      mode: 'browser_html',
      platform: 'win32',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(rHtml.ok, true);
    assert.equal(rHtml.status, 'browser_opened');
    assert.equal(shellExternalUrls.length, 1);
    assert.ok(shellExternalUrls[0].startsWith('file:///'));

    // browser_html 支持校验后的 https URL，拒绝 javascript: 与非 HTML 本地文件
    const rWebOk = await openLocalFileSafe('https://example.com/report', {
      mode: 'browser_html',
      electronShell: fakeShell
    });
    assert.equal(rWebOk.ok, true);
    assert.equal(rWebOk.status, 'browser_opened');
    assert.equal((await openLocalFileSafe('javascript:alert(1)', { mode: 'browser_html', electronShell: fakeShell })).ok, false);
    assert.equal((await openLocalFileSafe(ps1File, { mode: 'browser_html', electronShell: fakeShell })).status, 'not_html_file');
    assert.equal((await openLocalFileSafe(exeFile, { mode: 'browser_html', electronShell: fakeShell })).status, 'executable_blocked');

    // 符号链接双路径最严格层级校验（模拟 readme.txt -> evil.ps1 与 doc.pdf -> payload.exe 与 local.html -> evil.exe）
    const fakeSymlinkFs = {
      lstatSync: () => ({ isSymbolicLink: () => false }),
      statSync: () => ({ isDirectory: () => false, mode: 0o644 }),
      realpathSync: (p) => {
        if (String(p).endsWith('readme.txt')) return path.join(tmpDir, 'evil.ps1');
        if (String(p).endsWith('doc.pdf')) return path.join(tmpDir, 'payload.exe');
        if (String(p).endsWith('evil-link.html')) return path.join(tmpDir, 'payload.exe');
        if (String(p).endsWith('unc-link.txt')) return '\\\\evil-server\\share\\doc.txt';
        return p;
      }
    };
    const polTxtToPs1 = classifyLocalFileOpenPolicy(path.join(tmpDir, 'readme.txt'), fakeSymlinkFs, { platform: 'win32' });
    assert.equal(polTxtToPs1.tier, 'script_as_text');
    assert.equal(polTxtToPs1.safeTextFallback, true);
    const polPdfToExe = classifyLocalFileOpenPolicy(path.join(tmpDir, 'doc.pdf'), fakeSymlinkFs, { platform: 'win32' });
    assert.equal(polPdfToExe.tier, 'blocked_binary');
    const rLinkHtmlToExe = await openLocalFileSafe(path.join(tmpDir, 'evil-link.html'), {
      mode: 'browser_html',
      platform: 'win32',
      fs: fakeSymlinkFs,
      electronShell: fakeShell
    });
    assert.equal(rLinkHtmlToExe.ok, false);
    assert.equal(rLinkHtmlToExe.status, 'executable_blocked');
    const rLinkToUnc = await openLocalFileSafe(path.join(tmpDir, 'unc-link.txt'), {
      mode: 'default',
      platform: 'win32',
      fs: fakeSymlinkFs,
      electronShell: fakeShell
    });
    assert.equal(rLinkToUnc.ok, false);
    assert.equal(rLinkToUnc.status, 'unc_blocked');

    // UNC 路径在 statSync 之前直接阻断（零 SMB/NTLM 网络触发）
    let statCalledForUnc = false;
    const guardFs = {
      statSync: () => { statCalledForUnc = true; throw new Error('must not call statSync on UNC'); }
    };
    const rUncDirect = await openLocalFileSafe('\\\\evil-host\\share\\doc.pdf', {
      mode: 'default',
      platform: 'win32',
      fs: guardFs
    });
    assert.equal(rUncDirect.ok, false);
    assert.equal(rUncDirect.status, 'unc_blocked');
    assert.equal(statCalledForUnc, false, 'UNC 路径必须在触发文件系统 stat 前阻断');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8. probeLocalHtmlRisk 快速头部采样拦截超大与压缩单行 HTML，普通 HTML 放行，UNC 阻断', () => {
  const { probeLocalHtmlRisk } = require('../lib/meter-file-reveal');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-html-probe-'));
  try {
    const smallHtml = path.join(tmpDir, 'small.html');
    const largeHtml = path.join(tmpDir, 'large.html');
    const minifiedHtml = path.join(tmpDir, 'minified.htm');
    const mdFile = path.join(tmpDir, 'notes.md');
    fs.writeFileSync(smallHtml, '<!doctype html>\n<html><body><p>hello</p></body></html>\n', 'utf8');
    fs.writeFileSync(largeHtml, '<div>line</div>\n'.repeat(40000), 'utf8'); // ~640 KB
    fs.writeFileSync(minifiedHtml, '<!doctype html><html><body>' + 'a'.repeat(30 * 1024) + '</body></html>', 'utf8');
    fs.writeFileSync(mdFile, '# Title\n', 'utf8');

    const rSmall = probeLocalHtmlRisk(smallHtml);
    assert.equal(rSmall.ok, true);
    assert.equal(rSmall.isHtml, true);
    assert.equal(rSmall.risky, false);

    const rLarge = probeLocalHtmlRisk(largeHtml);
    assert.equal(rLarge.ok, true);
    assert.equal(rLarge.isHtml, true);
    assert.equal(rLarge.risky, true);
    assert.ok(rLarge.reasons.includes('large_file'));

    const rMin = probeLocalHtmlRisk(minifiedHtml);
    assert.equal(rMin.ok, true);
    assert.equal(rMin.isHtml, true);
    assert.equal(rMin.risky, true);
    assert.ok(rMin.reasons.includes('long_line'));
    assert.ok(rMin.maxLineBytes > 20 * 1024);

    const rMd = probeLocalHtmlRisk(mdFile);
    assert.equal(rMd.ok, true);
    assert.equal(rMd.isHtml, false);
    assert.equal(rMd.risky, false);

    const rUnc = probeLocalHtmlRisk('\\\\server\\share\\huge.html');
    assert.equal(rUnc.ok, false);
    assert.equal(rUnc.reason, 'unc_path_blocked');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('9. 渲染层分级右键菜单、文件预览顶栏注入、外部浏览器外跳修复、HTML 防卡死横幅与 i18n-runtime 高亮容器豁免', async () => {
  // 1) 客户端策略分类一致性
  assert.equal(AGContextMenuHub.classifyLocalFilePathClient('C:\\a\\tool.exe').tier, 'blocked_binary');
  assert.equal(AGContextMenuHub.classifyLocalFilePathClient('C:\\a\\run.ps1 .').tier, 'script_as_text');
  assert.equal(AGContextMenuHub.classifyLocalFilePathClient('C:\\a\\index.html').isHtml, true);
  assert.equal(AGContextMenuHub.classifyLocalFilePathClient('\\\\server\\share\\a.pdf').tier, 'unc_blocked');

  // 2) 构建轻量测试 DOM，覆盖右键菜单分级、预览顶栏快捷按钮、外跳按钮修复、大 HTML 防卡死拦截
  const docListeners = new Map();
  function makeEl(tag, initialAttrs = {}) {
    const attrs = { ...initialAttrs };
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      style: {},
      textContent: '',
      disabled: false,
      parentElement: null,
      children,
      isConnected: true,
      set innerHTML(v) {
        this._innerHTML = String(v || '');
        children.length = 0;
        if (this._innerHTML.includes('ag-cm-item-label')) {
          const lbl = makeEl('span', { class: 'ag-cm-item-label' });
          lbl.parentElement = this;
          children.push(lbl);
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      appendChild(c) { c.parentElement = this; children.push(c); return c; },
      remove() {
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
        this.parentElement = null;
        this.isConnected = false;
      },
      attachShadow() { const sr = makeEl('shadow-root'); sr.parentElement = this; this.shadowRoot = sr; return sr; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener(type, fn) { const arr = listeners.get(type); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
      click() {
        let prevented = false;
        const ev = { target: this, button: 0, preventDefault() { prevented = true; }, stopPropagation() {} };
        for (const fn of (docListeners.get('click') || [])) fn(ev);
        if (!prevented) {
          for (const fn of (listeners.get('click') || [])) fn(ev);
        }
        return prevented;
      },
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        let cur = this;
        while (cur) {
          for (const p of parts) {
            if (p.startsWith('.') && String(cur.className || '').split(/\s+/).includes(p.slice(1))) return cur;
            const mStarts = p.match(/^(?:([a-z]+))?\[([^=\]]+)\^="([^"]+)"\]$/);
            if (mStarts && (!mStarts[1] || cur.tagName.toLowerCase() === mStarts[1]) && String(cur.getAttribute(mStarts[2]) || '').startsWith(mStarts[3])) return cur;
            const mSub = p.match(/^(?:([a-z]+))?\[([^=\]]+)\*="([^"]+)"\]$/);
            if (mSub && (!mSub[1] || cur.tagName.toLowerCase() === mSub[1]) && String(cur.getAttribute(mSub[2]) || '').includes(mSub[3])) return cur;
            const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
            if (mEq && (!mEq[1] || cur.tagName.toLowerCase() === mEq[1]) && cur.getAttribute(mEq[2]) === mEq[3]) return cur;
            const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
            if (mHas && (!mHas[1] || cur.tagName.toLowerCase() === mHas[1]) && cur.getAttribute(mHas[2]) != null) return cur;
            if (p === cur.tagName.toLowerCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of (n.children || [])) {
            if (ch.closest && ch.closest(sel) === ch) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    head,
    body,
    documentElement: body,
    createElement: (t) => makeEl(t),
    getElementById: (id) => [...head.children, ...body.children].find((n) => n.id === id) || null,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { const arr = docListeners.get(type); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } }
  };
  const win = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };

  // 对话区含 exe、ps1、html 三类链接 + 预览顶栏 + 侧栏网页预览按钮
  const conv = makeEl('div', { 'data-testid': 'agent-response' });
  const exeLink = makeEl('a', { href: 'file:///C:/tmp/app.exe' });
  const ps1Link = makeEl('a', { href: 'file:///C:/tmp/run.ps1' });
  const hugeHtmlLink = makeEl('a', { href: 'file:///C:/tmp/huge.html' });
  const smallHtmlLink = makeEl('a', { href: 'file:///C:/tmp/small.html' });
  let hugeNativeOpens = 0;
  let smallNativeOpens = 0;
  hugeHtmlLink.addEventListener('click', () => { hugeNativeOpens += 1; });
  smallHtmlLink.addEventListener('click', () => { smallNativeOpens += 1; });
  conv.appendChild(exeLink);
  conv.appendChild(ps1Link);
  conv.appendChild(hugeHtmlLink);
  conv.appendChild(smallHtmlLink);

  const previewHdr = makeEl('div', { 'data-testid': 'file-preview-header', 'data-file-path': 'C:\\tmp\\deploy.ps1' });
  const browserPreview = makeEl('section', { 'data-testid': 'browser-preview-pane' });
  const iframe = makeEl('iframe', { src: 'https://docs.example.com/guide' });
  const extBtn = makeEl('button', { 'aria-label': 'Open in External Browser' });
  browserPreview.appendChild(iframe);
  browserPreview.appendChild(extBtn);

  body.appendChild(conv);
  body.appendChild(previewHdr);
  body.appendChild(browserPreview);

  const openCalls = [];
  const revealCalls = [];
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    platform: 'win32',
    lang: 'zh-CN',
    onRevealLocalFile: async (uri) => { revealCalls.push(uri); return { ok: true, status: 'file_revealed' }; },
    onOpenLocalFile: async (uri, mode) => { openCalls.push({ uri, mode }); return { ok: true, status: mode === 'browser_html' ? 'browser_opened' : 'opened_as_text' }; },
    onProbeLocalHtml: async (uri) => {
      if (uri.includes('huge.html')) return { ok: true, isHtml: true, risky: true, sizeBytes: 900 * 1024, maxLineBytes: 50000 };
      return { ok: true, isHtml: true, risky: false, sizeBytes: 1024, maxLineBytes: 120 };
    }
  });
  try {
    hub.start();

    // A) 文件预览顶栏应为 .ps1 注入「以纯文本打开」「选择打开方式」「在资源管理器中显示」
    const fpBar = previewHdr.querySelector('[data-testid="ag-file-preview-actions"]');
    assert.ok(fpBar, '预览顶栏应注入快捷操作条');
    const fpPrimary = fpBar.querySelector('[data-testid="ag-fp-open-default"]');
    assert.equal(fpPrimary.textContent, '以纯文本打开');
    fpPrimary.click();
    assert.deepEqual(openCalls[0], { uri: 'C:\\tmp\\deploy.ps1', mode: 'default' });

    previewHdr.setAttribute('data-file-path', '');
    fpPrimary.click();
    assert.equal(openCalls.length, 1, '路径移除后，旧按钮必须失效');
    previewHdr.setAttribute('data-file-path', '/workspace/test.js');
    hub.syncPreviewHeaderActions();
    const posixBtn = previewHdr.querySelector('[data-testid="ag-fp-open-default"]');
    assert.ok(posixBtn);
    assert.equal(AGContextMenuHub.extractPreviewHeaderTarget(previewHdr).rawUri, '/workspace/test.js');

    // B) 对话链接右键：exe 禁默认打开但保留「选择打开方式」
    for (const fn of (docListeners.get('contextmenu') || [])) {
      fn({ target: exeLink, clientX: 50, clientY: 60, preventDefault() {}, stopPropagation() {} });
    }
    const exeMenu = hub.getMenuHost().shadowRoot;
    assert.ok(exeMenu.querySelector('[data-testid="ag-cm-open-blocked"]').disabled, 'exe 右键默认打开项须置灰禁用');
    assert.ok(exeMenu.querySelector('[data-testid="ag-cm-open-with"]'), 'exe 右键应保留选择打开方式');
    hub.closeMenu();

    // C) 侧栏网页预览「Open in External Browser」按钮外跳修复
    const unrelated = makeEl('button', { 'aria-label': 'Open in External Browser', 'data-url': 'https://example.org/outside' });
    body.appendChild(unrelated);
    assert.equal(unrelated.click(), false);
    for (const fn of (docListeners.get('click') || [])) {
      fn({ target: extBtn, isTrusted: false, button: 0, preventDefault() { assert.fail('不能接管模拟点击'); } });
    }
    assert.equal(openCalls.length, 1);
    extBtn.click();
    assert.deepEqual(openCalls[1], { uri: 'https://docs.example.com/guide', mode: 'browser_html' });

    // D) 大体积本地 HTML 点击被拦截并弹出提示条，不直接触发宿主脆弱内置预览
    hugeHtmlLink.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hugeNativeOpens, 0, '大体积 HTML 须先拦截防止宿主卡死');
    const guardSr = hub.getHtmlGuardHost()?.shadowRoot;
    assert.ok(guardSr?.querySelector('[data-testid="ag-html-guard-banner"]'));
    // 点击「外部浏览器打开」
    guardSr.querySelector('[data-testid="ag-html-guard-open-browser"]').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(openCalls[2], { uri: 'file:///C:/tmp/huge.html', mode: 'browser_html' });

    // 再次点击大 HTML -> 选择「仍用内置预览」放行一次
    hugeHtmlLink.click();
    await new Promise((r) => setTimeout(r, 15));
    hub.getHtmlGuardHost().shadowRoot.querySelector('[data-testid="ag-html-guard-still-preview"]').click();
    assert.equal(hugeNativeOpens, 1, '用户明确选择仍用内置预览后应放行一次');

    // 小体积 HTML 探针通过后无缝自动放行
    smallHtmlLink.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(smallNativeOpens, 1, '小体积普通 HTML 应无缝放行');
  } finally {
    hub.dispose();
  }
  assert.equal(previewHdr.querySelector('[data-testid="ag-file-preview-actions"]'), null, 'dispose 后须清理预览顶栏注入节点');

  // 3) 校验 i18n-runtime.js 已豁免常见 HTML/代码高亮预览容器
  const i18nRuntimeSrc = fs.readFileSync(path.join(__dirname, '..', 'i18n', 'i18n-runtime.js'), 'utf8');
  for (const cls of ['syntax-highlighter', 'file-preview-code', 'cm-editor', 'language-html']) {
    assert.ok(i18nRuntimeSrc.includes(cls), `i18n-runtime.js 须豁免 HTML 预览高亮容器 ${cls}`);
  }

  // 4) 校验 localHtmlGuardEnabled 设置持久化
  const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');
  const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-html-guard-pref-'));
  try {
    assert.equal(getPluginSettings({ agDir: tmpCfgDir }).localHtmlGuardEnabled, true);
    assert.equal(savePluginSettings({ localHtmlGuardEnabled: false }, { agDir: tmpCfgDir }).ok, true);
    assert.equal(getPluginSettings({ agDir: tmpCfgDir }).localHtmlGuardEnabled, false);
  } finally {
    fs.rmSync(tmpCfgDir, { recursive: true, force: true });
  }
});

test('10. 三端桥接契约核验：IPC/Preload/Live-HTTP/IDE-Bridge 全对齐、渲染层零 callLiveHttpRoute、预览顶栏 exe/html/UNC 边界', () => {
  const { generateMeterPreloadCode } = require('../lib/modular-installer');
  const preloadCode = generateMeterPreloadCode();
  assert.ok(preloadCode.includes('openLocalFile:'), 'Preload 必须暴露 openLocalFile');
  assert.ok(preloadCode.includes('probeLocalHtml:'), 'Preload 必须暴露 probeLocalHtml');
  assert.ok(preloadCode.includes('context-meter:open-local-file'));
  assert.ok(preloadCode.includes('context-meter:probe-local-html'));

  const mainProcSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  assert.match(mainProcSrc, /ipcMain\.handle\('context-meter:open-local-file'/);
  assert.match(mainProcSrc, /ipcMain\.handle\('context-meter:probe-local-html'/);

  const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  assert.ok(liveHostSrc.includes("'/open-local-file'"));
  assert.ok(liveHostSrc.includes("'/probe-local-html'"));

  const rendererMainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.equal(rendererMainSrc.includes('callLiveHttpRoute'), false, '渲染层严禁使用 callLiveHttpRoute');

  // 预览顶栏对 .exe 不注入默认打开、对 .html 注入外部浏览器打开、对 UNC 不注入任何打开按钮
  const makeSimpleEl = (tag, attrs = {}) => {
    const a = { ...attrs };
    const ch = [];
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      children: ch,
      parentElement: null,
      style: {},
      textContent: '',
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(a, k) ? a[k] : null),
      setAttribute: (k, v) => { a[k] = String(v); },
      appendChild(c) { c.parentElement = this; ch.push(c); return c; },
      remove() { if (this.parentElement) { const i = this.parentElement.children.indexOf(this); if (i >= 0) this.parentElement.children.splice(i, 1); } },
      addEventListener() {},
      closest(sel) { return sel.includes('data-ag-ws-owned') && a['data-ag-ws-owned'] === 'true' ? this : null; },
      querySelector(sel) {
        for (const c of ch) {
          const m = sel.match(/\[([^=\]]+)="([^"]+)"\]/);
          if (m && c.getAttribute(m[1]) === m[2]) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      }
    };
  };
  const exeHdr = makeSimpleEl('div', { 'data-testid': 'file-preview-header', 'data-file-path': 'C:\\tmp\\setup.exe' });
  const htmlHdr = makeSimpleEl('div', { 'data-testid': 'file-preview-header', 'data-file-path': 'C:\\tmp\\chart.html' });
  const uncHdr = makeSimpleEl('div', { 'data-testid': 'file-preview-header', 'data-file-path': '\\\\evil\\share\\doc.pdf' });
  const doc = {
    head: makeSimpleEl('head'),
    body: makeSimpleEl('body'),
    createElement: (t) => makeSimpleEl(t),
    getElementById: () => null,
    querySelectorAll: (sel) => sel.includes('file-preview-header') ? [exeHdr, htmlHdr, uncHdr] : [],
    addEventListener() {},
    removeEventListener() {}
  };
  const hub = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true })
  });
  hub.start();
  assert.equal(exeHdr.querySelector('[data-testid="ag-fp-open-default"]'), null, '预览顶栏对 .exe 绝不注入默认打开按钮');
  assert.ok(exeHdr.querySelector('[data-testid="ag-fp-open-with"]'), '预览顶栏对 .exe 保留选择打开方式');
  assert.ok(htmlHdr.querySelector('[data-testid="ag-fp-open-browser"]'), '预览顶栏对 .html 注入外部浏览器打开按钮');
  assert.equal(uncHdr.querySelector('[data-testid="ag-file-preview-actions"]'), null, '预览顶栏对 UNC 路径不得注入打开按钮');
  hub.dispose();
});

test('11. 安全加固与 Live HTTP 回环实测：UNC 变形/软链前置拦截、OpenAs_RunDLL 空格路径、多 title 预览顶栏、Escape 关闭与真实 HTTP 路由', async () => {
  const http = require('node:http');
  const { isUncPath, openLocalFileSafe, probeLocalHtmlRisk } = require('../lib/meter-file-reveal');
  const { createLiveRequestHandler } = require('../lib/live-host');

  // 1) UNC 变形与设备命名空间在 statSync 之前一律拦截
  const uncVariants = [
    'file://///evil-host/share/doc.pdf',
    'file:///%5c%5cevil-host%5cshare%5cdoc.pdf',
    'file://localhost/%5c%5cevil-host%5cshare%5cdoc.pdf',
    '\\\\?\\unc/evil-host/share/doc.pdf',
    '//?/UNC/evil-host/share/doc.pdf',
    '\\\\.\\pipe\\evil-pipe'
  ];
  let statTouched = false;
  const zeroTouchFs = {
    statSync: () => { statTouched = true; throw new Error('must not touch statSync'); },
    lstatSync: () => { statTouched = true; throw new Error('must not touch lstatSync'); }
  };
  for (const variant of uncVariants) {
    assert.equal(isUncPath(variant), true, `isUncPath 须拦截变形 UNC: ${variant}`);
    assert.equal(AGContextMenuHub.isClientUncPath(variant), true, `isClientUncPath 须拦截变形 UNC: ${variant}`);
    const rOpen = await openLocalFileSafe(variant, { mode: 'default', platform: 'win32', fs: zeroTouchFs });
    assert.equal(rOpen.ok, false);
    assert.equal(rOpen.status, 'unc_blocked');
    const rProbe = probeLocalHtmlRisk(variant, { platform: 'win32', fs: zeroTouchFs });
    assert.equal(rProbe.ok, false);
    assert.equal(rProbe.reason, 'unc_path_blocked');
  }
  assert.equal(statTouched, false, '所有 UNC 变形必须在文件系统调用前阻断');

  // 2) 本地软链指向 UNC 目标：通过 lstatSync+readlinkSync 在 statSync 之前阻断，零 NTLM 探测
  let statCalledOnUncLink = false;
  const uncSymlinkFs = {
    lstatSync: () => ({ isSymbolicLink: () => true }),
    readlinkSync: () => '\\\\attacker.local\\share\\leak.html',
    statSync: () => { statCalledOnUncLink = true; return { isDirectory: () => false, size: 100 }; }
  };
  const rLinkOpen = await openLocalFileSafe('C:\\temp\\innocent.html', { mode: 'default', platform: 'win32', fs: uncSymlinkFs });
  assert.equal(rLinkOpen.status, 'unc_blocked');
  const rLinkProbe = probeLocalHtmlRisk('C:\\temp\\innocent.html', { platform: 'win32', fs: uncSymlinkFs });
  assert.equal(rLinkProbe.reason, 'unc_path_blocked');
  assert.equal(statCalledOnUncLink, false, '指向 UNC 的软链必须在 statSync 触发 SMB 之前拦截');

  // 3) Windows OpenAs_RunDLL 对含空格+中文路径必须传 windowsVerbatimArguments:true（防 libuv 加双引号导致 OpenAs_RunDLL 失败）
  //    并校验扩展危险后缀（.msixbundle / .appx / .workflow / .vb）
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr1-hardened-'));
  try {
    const spacedDir = path.join(tmpDir, 'My Folder 中文');
    fs.mkdirSync(spacedDir, { recursive: true });
    const spacedPdf = path.join(spacedDir, '报告 2026.pdf');
    const msixBundle = path.join(spacedDir, 'app.msixbundle');
    const vbScript = path.join(spacedDir, 'helper.vb');
    const bigHtml = path.join(spacedDir, 'huge_report.html');
    fs.writeFileSync(spacedPdf, '%PDF-1.4', 'utf8');
    fs.writeFileSync(msixBundle, 'PK', 'utf8');
    fs.writeFileSync(vbScript, 'MsgBox "hi"', 'utf8');
    fs.writeFileSync(bigHtml, '<!doctype html><div>' + 'x'.repeat(30 * 1024) + '</div>', 'utf8');

    const spawns = [];
    const fakeSpawn = (cmd, args, opts) => { spawns.push({ cmd, args, opts }); return { on() {}, unref() {} }; };
    const rOpenWithSpaced = await openLocalFileSafe(spacedPdf, { mode: 'open_with', platform: 'win32', spawnProcess: fakeSpawn });
    assert.equal(rOpenWithSpaced.ok, true);
    assert.equal(spawns[0].cmd, 'rundll32.exe');
    assert.equal(spawns[0].args[0], 'shell32.dll,OpenAs_RunDLL');
    assert.equal(spawns[0].args[1], fs.realpathSync(spacedPdf));
    assert.equal(spawns[0].opts.shell, false);
    assert.equal(spawns[0].opts.windowsVerbatimArguments, true, 'OpenAs_RunDLL 必须启用 windowsVerbatimArguments 避免空格路径被双引号破坏');

    const rBundle = await openLocalFileSafe(msixBundle, { mode: 'default', platform: 'win32', spawnProcess: fakeSpawn });
    assert.equal(rBundle.status, 'executable_blocked');
    const rVb = await openLocalFileSafe(vbScript, { mode: 'default', platform: 'win32', spawnProcess: fakeSpawn });
    assert.equal(rVb.status, 'opened_as_text');

    // 4) 预览顶栏前置 <button title="Close"> 不干扰后续真实文件路径节点识别，且复用顶栏更新属性后点击打开最新文件
    const makeEl = (tag, attrs = {}) => {
      const a = { ...attrs };
      const ch = [];
      const ls = new Map();
      return {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        children: ch,
        parentElement: null,
        style: {},
        textContent: '',
        isConnected: true,
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(a, k) ? a[k] : null),
        setAttribute: (k, v) => { a[k] = String(v); },
        appendChild(c) { c.parentElement = this; ch.push(c); return c; },
        remove() { if (this.parentElement) { const i = this.parentElement.children.indexOf(this); if (i >= 0) this.parentElement.children.splice(i, 1); } this.isConnected = false; },
        attachShadow() { const sr = makeEl('shadow-root'); this.shadowRoot = sr; return sr; },
        addEventListener(t, fn) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
        removeEventListener(t, fn) { const arr = ls.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
        click() { for (const fn of (ls.get('click') || [])) fn({ target: this, button: 0, preventDefault() {}, stopPropagation() {} }); },
        closest(sel) {
          const parts = String(sel || '').split(',').map((s) => s.trim());
          let cur = this;
          while (cur) {
            for (const p of parts) {
              const mStarts = p.match(/^(?:([a-z]+))?\[([^=\]]+)\^="([^"]+)"\]$/);
              if (mStarts && (!mStarts[1] || cur.tagName.toLowerCase() === mStarts[1]) && String(cur.getAttribute(mStarts[2]) || '').startsWith(mStarts[3])) return cur;
              const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
              if (mEq && (!mEq[1] || cur.tagName.toLowerCase() === mEq[1]) && cur.getAttribute(mEq[2]) === mEq[3]) return cur;
              const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
              if (mHas && (!mHas[1] || cur.tagName.toLowerCase() === mHas[1]) && cur.getAttribute(mHas[2]) != null) return cur;
              if (p === cur.tagName.toLowerCase()) return cur;
            }
            cur = cur.parentElement;
          }
          return null;
        },
        querySelectorAll(sel) {
          const out = [];
          const walk = (n) => {
            for (const c of (n.children || [])) {
              const hit = sel.split(',').some((part) => {
                const p = part.trim();
                const mEq = p.match(/^\[([^=\]]+)="([^"]+)"\]$/);
                if (mEq) return c.getAttribute(mEq[1]) === mEq[2];
                const mHas = p.match(/^\[([^=\]]+)\]$/);
                if (mHas) return c.getAttribute(mHas[1]) != null;
                return false;
              });
              if (hit) out.push(c);
              walk(c);
            }
          };
          walk(this);
          return out;
        },
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
      };
    };
    const hdr = makeEl('div', { 'data-testid': 'file-preview-header' });
    const closeBtn = makeEl('button', { title: 'Close' });
    const pathSpan = makeEl('span', { title: spacedPdf });
    hdr.appendChild(closeBtn);
    hdr.appendChild(pathSpan);
    const extracted = AGContextMenuHub.extractPreviewHeaderTarget(hdr);
    assert.equal(extracted?.rawUri, spacedPdf, '前置 title="Close" 按钮不得遮蔽后续真实文件路径节点');

    const docLs = new Map();
    const openLog = [];
    const doc = {
      head: makeEl('head'),
      body: makeEl('body'),
      documentElement: makeEl('html'),
      createElement: (t) => makeEl(t),
      getElementById: () => null,
      querySelectorAll: (sel) => sel.includes('file-preview-header') ? [hdr] : [],
      addEventListener(t, fn) { if (!docLs.has(t)) docLs.set(t, []); docLs.get(t).push(fn); },
      removeEventListener(t, fn) { const arr = docLs.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } }
    };
    const hub = AGContextMenuHub.createContextMenuHub({
      document: doc,
      window: { addEventListener() {}, removeEventListener() {} },
      onOpenLocalFile: async (uri, mode) => { openLog.push({ uri, mode }); return { ok: true }; },
      onRevealLocalFile: async () => ({ ok: true })
    });
    hub.start();
    const defBtn = hdr.querySelector('[data-testid="ag-fp-open-default"]');
    assert.ok(defBtn);
    // 模拟宿主 React 原地更新属性切换文件（在防抖未完成前点击按钮仍必须解析最新路径）
    pathSpan.setAttribute('title', vbScript);
    defBtn.click();
    assert.equal(openLog[0]?.uri, vbScript, '点击预览顶栏按钮须实时读取最新文件路径，不得误开旧文件');
    hub.dispose();

    // 4b) HTML 防卡死横幅 Escape 关闭 + Ctrl+Click 不拦截
    const convDiv = makeEl('div', { 'data-testid': 'agent-response' });
    const htmlA = makeEl('a', { href: `file:///${bigHtml.replace(/\\/g, '/')}` });
    convDiv.appendChild(htmlA);
    doc.body.appendChild(convDiv);
    let probeCalls = 0;
    const hubGuard = AGContextMenuHub.createContextMenuHub({
      document: doc,
      window: { addEventListener() {}, removeEventListener() {} },
      onOpenLocalFile: async () => ({ ok: true }),
      onProbeLocalHtml: async () => {
        probeCalls += 1;
        return { ok: true, isHtml: true, risky: true, sizeBytes: 700 * 1024, maxLineBytes: 30000 };
      }
    });
    hubGuard.start();
    // Ctrl+Click 不触发 HTML guard 拦截
    let ctrlPrevented = false;
    for (const fn of (docLs.get('click') || [])) {
      fn({ target: htmlA, button: 0, ctrlKey: true, preventDefault() { ctrlPrevented = true; }, stopPropagation() {} });
    }
    assert.equal(ctrlPrevented, false, 'Ctrl+Click 修饰键点击不得被 HTML 防卡死保险丝拦截');
    assert.equal(probeCalls, 0);
    // 普通点击触发横幅，按 Escape 自动关闭
    for (const fn of (docLs.get('click') || [])) {
      fn({ target: htmlA, button: 0, preventDefault() {}, stopPropagation() {} });
    }
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(hubGuard.getHtmlGuardHost(), '大体积 HTML 点击须弹出防卡死横幅');
    for (const fn of (docLs.get('keydown') || [])) {
      fn({ key: 'Escape' });
    }
    assert.equal(hubGuard.getHtmlGuardHost(), null, '按 Escape 须关闭 HTML 防卡死横幅');
    hubGuard.dispose();

    // 5) 真实 Live HTTP 本地回环往返校验 /probe-local-html 与 /open-local-file（含 Origin/Token 403 鉴权校验）
    const secret = 'test-live-secret-pr1';
    const allowedOrigin = 'http://127.0.0.1:1';
    const handler = createLiveRequestHandler({
      secret,
      api: { origin: allowedOrigin, origins: [allowedOrigin] },
      backendSource: 'live-http'
    });
    const srv = http.createServer(handler);
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const { port } = srv.address();
    try {
      const postJson = async (route, bodyObj, token = secret, origin = allowedOrigin) => {
        const res = await fetch(`http://127.0.0.1:${port}${route}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            'x-ag-context-token': token
          },
          body: JSON.stringify(bodyObj)
        });
        const text = await res.text();
        return { status: res.status, data: text ? JSON.parse(text) : null };
      };

      const unauth = await postJson('/probe-local-html', { uri: bigHtml }, 'wrong-token');
      assert.equal(unauth.status, 403, '错误 Token 必须返回 403');
      const badOrigin = await postJson('/probe-local-html', { uri: bigHtml }, secret, 'https://evil.example.com');
      assert.equal(badOrigin.status, 403, '非本机白名单 Origin 必须返回 403');

      const probed = await postJson('/probe-local-html', { uri: bigHtml });
      assert.equal(probed.status, 200);
      assert.equal(probed.data.ok, true);
      assert.equal(probed.data.isHtml, true);
      assert.equal(probed.data.risky, true);
      assert.equal(probed.data.backendSource, 'live-http');
      assert.equal(probed.data.localPath, undefined);
      assert.equal(probed.data.realPath, undefined);

      const blockedBin = await postJson('/open-local-file', { uri: msixBundle, mode: 'default' });
      assert.equal(blockedBin.status, 200);
      assert.equal(blockedBin.data.ok, false);
      assert.equal(blockedBin.data.status, 'executable_blocked');
      assert.equal(blockedBin.data.targetPath, undefined);
      assert.equal(blockedBin.data.policy, undefined);

      const blockedUnc = await postJson('/open-local-file', { uri: '\\\\evil\\share\\a.pdf', mode: 'default' });
      assert.equal(blockedUnc.status, 200);
      assert.equal(blockedUnc.data.ok, false);
      assert.equal(blockedUnc.data.status, 'unc_blocked');
    } finally {
      await new Promise((resolve) => srv.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. 深度安全与竞态加固：父目录 UNC 软链零 SMB 拦截、revealLocalFileInManager 阻断 UNC、高危后缀补全、非字符串安全拒绝与 HTML 探针竞态隔离', async () => {
  const {
    isUncPath,
    parseLocalFileTarget,
    revealLocalFileInManager,
    classifyLocalFileOpenPolicy,
    openLocalFileSafe,
    probeLocalHtmlRisk
  } = require('../lib/meter-file-reveal');

  // 1) 父目录软链/联接指向 UNC 时，必须自顶向下逐段拦截，绝不可对子文件触发 lstatSync / statSync / realpathSync
  const touchedPaths = [];
  const parentUncFs = {
    lstatSync(p) {
      touchedPaths.push(`lstat:${p}`);
      if (p === 'C:\\work\\linked_dir') return { isSymbolicLink: () => true };
      if (p === 'C:\\work') return { isSymbolicLink: () => false };
      throw new Error(`must not lstat child beneath UNC dir: ${p}`);
    },
    readlinkSync(p) {
      touchedPaths.push(`readlink:${p}`);
      if (p === 'C:\\work\\linked_dir') return '\\\\attacker.local\\share';
      return '';
    },
    statSync(p) {
      touchedPaths.push(`stat:${p}`);
      throw new Error(`must not stat child beneath UNC dir: ${p}`);
    },
    realpathSync(p) {
      touchedPaths.push(`realpath:${p}`);
      throw new Error(`must not realpath child beneath UNC dir: ${p}`);
    }
  };
  const rParentOpen = await openLocalFileSafe('C:\\work\\linked_dir\\innocent.html', {
    mode: 'default',
    platform: 'win32',
    fs: parentUncFs
  });
  assert.equal(rParentOpen.ok, false);
  assert.equal(rParentOpen.status, 'unc_blocked');
  assert.equal(touchedPaths.some((entry) => entry.includes('innocent.html')), false, '父目录 UNC 软链拦截前绝不可访问子文件路径');

  const rParentProbe = probeLocalHtmlRisk('C:\\work\\linked_dir\\innocent.html', {
    platform: 'win32',
    fs: parentUncFs
  });
  assert.equal(rParentProbe.ok, false);
  assert.equal(rParentProbe.reason, 'unc_path_blocked');

  const rParentReveal = revealLocalFileInManager('C:\\work\\linked_dir\\innocent.html', {
    platform: 'win32',
    fs: parentUncFs,
    spawnProcess: () => { throw new Error('must not spawn for UNC symlink'); }
  });
  assert.equal(rParentReveal.ok, false);
  assert.equal(rParentReveal.status, 'unc_blocked');

  // 本地 Windows 联接返回 \\?\C:\real_dir 时必须正常放行，不误杀本地目录联接
  const localJunctionFs = {
    lstatSync(p) {
      if (p === 'C:\\work\\local_junc') return { isSymbolicLink: () => true };
      return { isSymbolicLink: () => false };
    },
    readlinkSync(p) {
      if (p === 'C:\\work\\local_junc') return '\\\\?\\C:\\real_dir';
      return '';
    },
    statSync: () => ({ isDirectory: () => false, mode: 0o644, size: 16 }),
    realpathSync: () => 'C:\\real_dir\\notes.pdf'
  };
  const localJuncSpawns = [];
  const rLocalJunc = await openLocalFileSafe('C:\\work\\local_junc\\notes.pdf', {
    mode: 'default',
    platform: 'win32',
    fs: localJunctionFs,
    spawnProcess: (cmd, args, opts) => { localJuncSpawns.push({ cmd, args, opts }); return { on() {}, unref() {} }; }
  });
  assert.equal(rLocalJunc.ok, true);
  assert.equal(rLocalJunc.status, 'file_opened');
  assert.equal(localJuncSpawns.length, 1);

  // 2) revealLocalFileInManager 阻断直接 UNC / file:// UNC / file:\\ UNC，零 statSync 与零 spawn
  let revealStatHit = false;
  let revealSpawnHit = false;
  const revealGuardFs = {
    statSync: () => { revealStatHit = true; return { isDirectory: () => false }; }
  };
  for (const badUnc of ['\\\\attacker.local\\share\\doc.pdf', 'file://attacker.local/share/doc.pdf', 'file:\\\\attacker.local\\share\\doc.pdf']) {
    const r = revealLocalFileInManager(badUnc, {
      platform: 'win32',
      fs: revealGuardFs,
      spawnProcess: () => { revealSpawnHit = true; return { on() {}, unref() {} }; }
    });
    assert.equal(r.ok, false, `reveal 必须阻断 UNC: ${badUnc}`);
    assert.equal(r.status, 'unc_blocked');
  }
  assert.equal(revealStatHit, false, 'reveal 阻断 UNC 时不得触发 statSync');
  assert.equal(revealSpawnHit, false, 'reveal 阻断 UNC 时不得启动 explorer');

  // 3) 补全 Windows / macOS 高危后缀分类，前后端保持严格一致
  const fakeNormalFs = {
    lstatSync: () => ({ isSymbolicLink: () => false }),
    statSync: () => ({ isDirectory: () => false, mode: 0o644 }),
    realpathSync: (p) => p
  };
  for (const binFile of ['patch.msu', 'transform.mst', 'net.library-ms', 'q.searchConnector-ms', 'q.search-ms', 'pin.website', 'app.pyz', 'app.pyzw', 'auto.scpt', 'auto.scptd']) {
    const full = `C:\\tmp\\${binFile}`;
    assert.equal(classifyLocalFileOpenPolicy(full, fakeNormalFs, { platform: 'win32' }).tier, 'blocked_binary', `后端应阻断 ${binFile}`);
    assert.equal(AGContextMenuHub.classifyLocalFilePathClient(full).tier, 'blocked_binary', `前端应阻断 ${binFile}`);
  }
  for (const scriptFile of ['evil.sct', 'evil.wsc', 'macro.vba', 'launch.tool']) {
    const full = `C:\\tmp\\${scriptFile}`;
    assert.equal(classifyLocalFileOpenPolicy(full, fakeNormalFs, { platform: 'win32' }).tier, 'script_as_text', `后端应纯文本降级 ${scriptFile}`);
    assert.equal(AGContextMenuHub.classifyLocalFilePathClient(full).tier, 'script_as_text', `前端应纯文本降级 ${scriptFile}`);
  }

  // 4) 非字符串 / null-prototype 输入及非法 mode 绝不抛 TypeError
  const nullProto = Object.create(null);
  assert.equal(isUncPath(nullProto), false);
  assert.equal(parseLocalFileTarget(nullProto).ok, false);
  assert.equal(revealLocalFileInManager(nullProto).ok, false);
  assert.equal((await openLocalFileSafe(nullProto)).ok, false);
  assert.equal((await openLocalFileSafe('C:\\tmp\\a.pdf', { mode: nullProto })).status, 'invalid_mode');
  assert.equal(probeLocalHtmlRisk(nullProto).ok, false);
  assert.equal(typeof AGContextMenuHub.getMenuCopy('toString'), 'object');
  assert.equal(AGContextMenuHub.getMenuCopy('toString').copyFilePath, AGContextMenuHub.CONTEXT_MENU_I18N.en.copyFilePath);

  // 5) 异步 HTML 探针竞态隔离：先点慢 huge.html，再点快 small.html，过期的 huge.html 探针不得反客为主弹出横幅
  const docListeners = new Map();
  const makeEl = (tag, initialAttrs = {}) => {
    const attrs = { ...initialAttrs };
    const ls = new Map();
    const ch = [];
    return {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      style: {},
      textContent: '',
      children: ch,
      parentElement: null,
      isConnected: true,
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      setAttribute: (k, v) => { attrs[k] = String(v); },
      appendChild(c) { c.parentElement = this; ch.push(c); return c; },
      remove() {
        if (this.parentElement) {
          const i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
        }
        this.parentElement = null;
        this.isConnected = false;
      },
      attachShadow() { const sr = makeEl('shadow-root'); sr.parentElement = this; this.shadowRoot = sr; return sr; },
      addEventListener(t, fn) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
      removeEventListener(t, fn) { const arr = ls.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
      click() {
        let prevented = false;
        const ev = { target: this, button: 0, preventDefault() { prevented = true; }, stopPropagation() {} };
        for (const fn of (docListeners.get('click') || [])) fn(ev);
        if (!prevented) {
          for (const fn of (ls.get('click') || [])) fn(ev);
        }
      },
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        let cur = this;
        while (cur) {
          for (const p of parts) {
            const mStarts = p.match(/^(?:([a-z]+))?\[([^=\]]+)\^="([^"]+)"\]$/);
            if (mStarts && (!mStarts[1] || cur.tagName.toLowerCase() === mStarts[1]) && String(cur.getAttribute(mStarts[2]) || '').startsWith(mStarts[3])) return cur;
            const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
            if (mEq && (!mEq[1] || cur.tagName.toLowerCase() === mEq[1]) && cur.getAttribute(mEq[2]) === mEq[3]) return cur;
            const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
            if (mHas && (!mHas[1] || cur.tagName.toLowerCase() === mHas[1]) && cur.getAttribute(mHas[2]) != null) return cur;
            if (p === cur.tagName.toLowerCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll() { return []; },
      querySelector() { return null; }
    };
  };
  const body = makeEl('body');
  const conv = makeEl('div', { 'data-testid': 'agent-response' });
  const slowHuge = makeEl('a', { href: 'file:///C:/tmp/slow-huge.html' });
  const fastSmall = makeEl('a', { href: 'file:///C:/tmp/fast-small.html' });
  let fastSmallOpened = 0;
  fastSmall.addEventListener('click', () => { fastSmallOpened += 1; });
  conv.appendChild(slowHuge);
  conv.appendChild(fastSmall);
  body.appendChild(conv);
  const doc = {
    head: makeEl('head'),
    body,
    documentElement: body,
    createElement: (t) => makeEl(t),
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = docListeners.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } }
  };
  let resolveSlowProbe = null;
  const hubRace = AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    onOpenLocalFile: async () => ({ ok: true }),
    onProbeLocalHtml: (uri) => {
      if (uri.includes('slow-huge.html')) {
        return new Promise((resolve) => { resolveSlowProbe = resolve; });
      }
      return Promise.resolve({ ok: true, isHtml: true, risky: false, sizeBytes: 512, maxLineBytes: 80 });
    }
  });
  try {
    hubRace.start();
    slowHuge.click();
    fastSmall.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(fastSmallOpened, 1, '后点击的小体积 HTML 应正常打开');
    assert.equal(typeof resolveSlowProbe, 'function');
    resolveSlowProbe({ ok: true, isHtml: true, risky: true, sizeBytes: 900 * 1024, maxLineBytes: 40000 });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hubRace.getHtmlGuardHost(), null, '过期的异步 HTML 探针结果不得延迟弹出防卡死横幅');
  } finally {
    hubRace.dispose();
  }
});

test('13. 现有系统集成：#350 宿主主题色板继承与事件清理、文件/产物列表及插件视图右键扩展、启停门禁协同与 i18n-runtime 字节一致', async () => {
  const { createPluginToggleGate } = require('../src/renderer/plugin-gate');

  // 1) 校验 i18n/i18n-runtime.js === src/i18n/i18n-runtime.js 字节级一致
  const runtimeA = fs.readFileSync(path.join(__dirname, '..', 'i18n', 'i18n-runtime.js'));
  const runtimeB = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', 'i18n-runtime.js'));
  assert.equal(Buffer.compare(runtimeA, runtimeB), 0, 'i18n/i18n-runtime.js 必须与 src/i18n/i18n-runtime.js 字节完全一致');

  // 2) 构建支持 #id / 属性子串 / composedPath / window 事件的测试 DOM
  const docListeners = new Map();
  const winListeners = new Map();
  const makeEl = (tag, initialAttrs = {}) => {
    const attrs = { ...initialAttrs };
    const ls = new Map();
    const ch = [];
    const classes = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      id: attrs.id || '',
      style: {},
      textContent: '',
      children: ch,
      parentElement: null,
      isConnected: true,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      set innerHTML(v) {
        this._innerHTML = String(v || '');
        ch.length = 0;
        if (this._innerHTML.includes('ag-cm-item-label')) {
          const lbl = makeEl('span', { class: 'ag-cm-item-label' });
          lbl.parentElement = el;
          ch.push(lbl);
        }
      },
      get innerHTML() { return this._innerHTML || ''; },
      getAttribute: (k) => (k === 'id' ? (el.id || null) : (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null)),
      setAttribute: (k, v) => { attrs[k] = String(v); if (k === 'id') el.id = String(v); if (k === 'class') el.className = String(v); },
      removeAttribute: (k) => { delete attrs[k]; if (k === 'id') el.id = ''; },
      appendChild(c) { c.parentElement = el; c.isConnected = true; ch.push(c); return c; },
      remove() {
        if (el.parentElement) {
          const i = el.parentElement.children.indexOf(el);
          if (i >= 0) el.parentElement.children.splice(i, 1);
        }
        el.parentElement = null;
        el.isConnected = false;
      },
      attachShadow() { const sr = makeEl('shadow-root'); sr.parentElement = el; el.shadowRoot = sr; return sr; },
      addEventListener(t, fn) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
      removeEventListener(t, fn) { const arr = ls.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
      closest(sel) {
        const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
        let cur = el;
        while (cur) {
          for (const p of parts) {
            if (p.startsWith('#') && cur.id === p.slice(1)) return cur;
            if (p.startsWith('.') && cur.classList?.contains?.(p.slice(1))) return cur;
            const mStarts = p.match(/^(?:([a-z]+))?\[([^=\]]+)\^="([^"]+)"\]$/);
            if (mStarts && (!mStarts[1] || cur.tagName.toLowerCase() === mStarts[1]) && String(cur.getAttribute(mStarts[2]) || '').startsWith(mStarts[3])) return cur;
            const mSub = p.match(/^(?:([a-z]+))?\[([^=\]]+)\*="([^"]+)"\]$/);
            if (mSub && (!mSub[1] || cur.tagName.toLowerCase() === mSub[1]) && String(cur.getAttribute(mSub[2]) || '').includes(mSub[3])) return cur;
            const mEq = p.match(/^(?:([a-z]+))?\[([^=\]]+)="([^"]+)"\]$/);
            if (mEq && (!mEq[1] || cur.tagName.toLowerCase() === mEq[1]) && cur.getAttribute(mEq[2]) === mEq[3]) return cur;
            const mHas = p.match(/^(?:([a-z]+))?\[([^=\]]+)\]$/);
            if (mHas && (!mHas[1] || cur.tagName.toLowerCase() === mHas[1]) && cur.getAttribute(mHas[2]) != null) return cur;
            if (p === cur.tagName.toLowerCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (c.closest && c.closest(sel) === c) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };

  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    head,
    body,
    documentElement: body,
    createElement: (t) => makeEl(t),
    getElementById: (id) => [...head.children, ...body.children].find((n) => n.id === id) || null,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = docListeners.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } }
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = winListeners.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); }
  };

  // A) 扩展右键作用域：file-tree / file-list / artifact / #ag-context-insights-page / #fsp-root
  const fileTree = makeEl('div', { 'data-testid': 'workspace-file-tree' });
  const treeLink = makeEl('a', { href: 'file:///C:/repo/src/app.js' });
  const treePlain = makeEl('span'); treePlain.textContent = 'C:\\repo\\src\\plain.js';
  const treeWeb = makeEl('a', { href: 'https://example.com/docs' });
  const treeImg = makeEl('img', { src: 'file:///C:/repo/pic.png' });
  const treePre = makeEl('pre');
  const treeCodeLink = makeEl('a', { href: 'file:///C:/repo/in-pre.js' });
  treePre.appendChild(treeCodeLink);
  fileTree.appendChild(treeLink);
  fileTree.appendChild(treePlain);
  fileTree.appendChild(treeWeb);
  fileTree.appendChild(treeImg);
  fileTree.appendChild(treePre);

  const fileList = makeEl('div', { 'data-testid': 'changed-file-list' });
  const listLink = makeEl('div', { 'data-file-path': 'C:\\repo\\README.md' });
  fileList.appendChild(listLink);

  const artifactBox = makeEl('div', { 'data-testid': 'artifact-card' });
  const artifactLink = makeEl('span', { 'data-local-path': 'C:\\repo\\plan.html' });
  artifactBox.appendChild(artifactLink);

  const insightsPage = makeEl('div', { id: 'ag-context-insights-page', 'data-ag-ws-owned': 'true' });
  const insightsLink = makeEl('a', { href: 'file:///C:/repo/stats.json' });
  const insightsWeb = makeEl('a', { href: 'https://github.com/org/repo' });
  insightsPage.appendChild(insightsLink);
  insightsPage.appendChild(insightsWeb);

  const shadowHost = makeEl('div', { id: 'ag-context-meter', 'data-ag-ws-owned': 'true' });
  const fspRoot = makeEl('div', { id: 'fsp-root' });
  const fspLink = makeEl('span', { 'data-uri': 'file:///C:/repo/transcript.md' });
  fspRoot.appendChild(fspLink);

  const previewHdr = makeEl('div', { 'data-testid': 'file-preview-header', 'data-file-path': 'C:\\repo\\preview.md' });
  const conv = makeEl('div', { 'data-testid': 'agent-response' });
  const hugeHtml = makeEl('a', { href: 'file:///C:/repo/huge.html' });
  conv.appendChild(hugeHtml);

  body.appendChild(fileTree);
  body.appendChild(fileList);
  body.appendChild(artifactBox);
  body.appendChild(insightsPage);
  body.appendChild(shadowHost);
  body.appendChild(previewHdr);
  body.appendChild(conv);

  for (const attr of ['data-file-path', 'data-local-path']) {
    const htmlItem = makeEl('div', { [attr]: '/workspace/report.html' });
    fileTree.appendChild(htmlItem);
    assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(htmlItem)?.rawUri, '/workspace/report.html');
    assert.equal(AGContextMenuHub.extractLocalFileClickTarget(htmlItem)?.rawUri, '/workspace/report.html');
  }
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(treeLink)?.rawUri, 'file:///C:/repo/src/app.js');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(listLink)?.rawUri, 'C:\\repo\\README.md');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(artifactLink)?.rawUri, 'C:\\repo\\plan.html');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(insightsLink)?.rawUri, 'file:///C:/repo/stats.json');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(fspLink)?.rawUri, 'file:///C:/repo/transcript.md');

  // 非法/受保护目标在扩展作用域内一律放行原生右键
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(treePlain), null, '文件树纯文本不得拦截');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(treeWeb), null, '普通网页链接不得拦截');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(treeImg), null, '图片元素不得拦截');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(treeCodeLink), null, '围栏代码块 <pre> 内链接不得拦截');
  assert.equal(AGContextMenuHub.extractLocalFileTargetFromEvent(insightsWeb), null, '插件视图内普通网页链接不得拦截');

  // B) #350 宿主主题令牌、syncThemeTarget、ag-host-theme-palette-change、markPluginOwnedNode 与 plugin-gate 协同
  const syncedNodes = [];
  const markedNodes = [];
  let activeTone = 'dark';
  const prevMark = globalThis.__AG_MARK_PLUGIN_NODE__;
  globalThis.__AG_MARK_PLUGIN_NODE__ = (node) => {
    markedNodes.push(node);
    node.setAttribute?.('data-ag-plugin-i18n', 'true');
    node.classList?.add?.('ag-i18n-skip-editor-instance');
    return node;
  };

  let hub = null;
  let resolvePendingProbe = null;
  const createHub = () => AGContextMenuHub.createContextMenuHub({
    document: doc,
    window: win,
    platform: 'win32',
    lang: 'zh-CN',
    getTheme: () => activeTone,
    syncThemeTarget: (node) => {
      syncedNodes.push(node);
      node.setAttribute?.('data-panel-tone', activeTone);
    },
    onOpenLocalFile: async () => ({ ok: true }),
    onRevealLocalFile: async () => ({ ok: true }),
    onProbeLocalHtml: () => new Promise((resolve) => { resolvePendingProbe = resolve; })
  });

  const gate = createPluginToggleGate({ initialEnabled: true });
  gate.register('context-menu-hub', {
    order: 30,
    initialMounted: false,
    mount: () => {
      hub = createHub();
      hub.start();
    },
    dispose: () => {
      hub?.dispose?.();
      hub = null;
    }
  });

  try {
    hub = createHub();
    hub.start();

    // 验证 .ag-fp-actions 注入与 i18n-skip 标记 + 宿主主题令牌 CSS
    const fpBar = previewHdr.querySelector('[data-testid="ag-file-preview-actions"]');
    assert.ok(fpBar);
    assert.equal(fpBar.getAttribute('data-ag-plugin-i18n'), 'true');
    assert.ok(markedNodes.includes(fpBar));
    assert.equal(fpBar.getAttribute('data-panel-tone'), 'dark');
    const fpStyle = doc.getElementById('ag-file-preview-actions-style');
    assert.ok(fpStyle && fpStyle.textContent.includes('var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg,'));
    assert.ok(fpStyle.textContent.includes('var(--ag-host-accent,'));
    assert.ok(fpStyle.textContent.includes('[data-panel-tone="light"]'));

    // Shadow DOM (#fsp-root) 经 composedPath() 打开文件右键菜单，验证菜单 CSS 令牌与标记
    for (const [scope, attr] of [[fspRoot, 'data-fsp-pv-path'], [insightsPage, 'data-ag-file-path']]) {
      const localBtn = makeEl('button', { [attr]: '/workspace/page.html' });
      scope.appendChild(localBtn);
      for (const fn of (docListeners.get('click') || [])) {
        fn({ target: shadowHost, button: 0, isTrusted: true,
          composedPath: () => [localBtn, scope, shadowHost, body],
          preventDefault() { assert.fail('插件的展开、定位、跳转不应由 HTML 守卫接管'); },
          stopPropagation() { assert.fail('应保留原始点击'); }
        });
      }
      assert.equal(resolvePendingProbe, null);
    }
    let fspPrevented = false;
    for (const fn of (docListeners.get('contextmenu') || [])) {
      fn({
        target: shadowHost,
        composedPath: () => [fspLink, fspRoot, shadowHost, body],
        clientX: 120,
        clientY: 140,
        preventDefault() { fspPrevented = true; },
        stopPropagation() {}
      });
    }
    assert.equal(fspPrevented, true, '#fsp-root 内显式本地文件链接右键须经 composedPath() 命中');
    const menuHost = hub.getMenuHost();
    assert.ok(menuHost);
    assert.equal(menuHost.getAttribute('data-ag-plugin-i18n'), 'true');
    assert.ok(markedNodes.includes(menuHost));
    assert.equal(menuHost.getAttribute('data-panel-tone'), 'dark');
    const menuStyle = menuHost.shadowRoot.children[0]?.textContent || '';
    for (const token of [
      'var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg,',
      'var(--ag-host-fg,',
      'var(--ag-host-border,',
      'var(--ag-host-accent,',
      'var(--ag-host-accent-text,',
      '[data-panel-tone="light"]',
      '[data-panel-tone="dark"]'
    ]) {
      assert.ok(menuStyle.includes(token), `右键菜单与 HTML 守卫样式须消费 ${token}`);
    }

    // 触发 ag-host-theme-palette-change -> menuHost 与 .ag-fp-actions 实时切换至 light tone
    activeTone = 'light';
    win.dispatchEvent({ type: 'ag-host-theme-palette-change' });
    assert.equal(menuHost.getAttribute('data-panel-tone'), 'light');
    assert.equal(fpBar.getAttribute('data-panel-tone'), 'light');

    // 关闭 fileLinkContextMenuEnabled -> 关闭已打开文件菜单并卸载 .ag-fp-actions；重新开启 -> 恢复注入
    hub.setConfig({ fileLinkContextMenuEnabled: false });
    assert.equal(hub.isMenuOpen(), false, '关闭 fileLinkContextMenuEnabled 须关闭已打开的文件右键菜单');
    assert.equal(previewHdr.querySelector('[data-testid="ag-file-preview-actions"]'), null, '关闭 fileLinkContextMenuEnabled 须移除预览顶栏按钮');
    hub.setConfig({ fileLinkContextMenuEnabled: true });
    assert.ok(previewHdr.querySelector('[data-testid="ag-file-preview-actions"]'), '重新开启 fileLinkContextMenuEnabled 须恢复预览顶栏按钮');

    // 触发大 HTML 探针展示横幅，再经 plugin-gate suspendAll -> 清理横幅、.ag-fp-actions 与 theme 监听
    for (const fn of (docListeners.get('click') || [])) {
      fn({ target: hugeHtml, button: 0, preventDefault() {}, stopPropagation() {} });
    }
    resolvePendingProbe({ ok: true, isHtml: true, risky: true, sizeBytes: 800 * 1024, maxLineBytes: 40000 });
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(hub.getHtmlGuardHost(), 'HTML 防卡死横幅须已弹出');
    assert.equal(hub.getHtmlGuardHost().getAttribute('data-panel-tone'), 'light');

    // 再发一个在途探针，随后立即 suspendAll
    for (const fn of (docListeners.get('click') || [])) {
      fn({ target: hugeHtml, button: 0, preventDefault() {}, stopPropagation() {} });
    }
    const staleResolve = resolvePendingProbe;

    // 标记当前 hub 已挂载并执行 plugin-gate suspendAll
    const gate2 = createPluginToggleGate({ initialEnabled: true });
    gate2.register('context-menu-hub', {
      order: 30,
      initialMounted: true,
      mount: () => { hub = createHub(); hub.start(); },
      dispose: () => { hub?.dispose?.(); hub = null; }
    });
    gate2.suspendAll('test-suspend');
    assert.equal(doc.getElementById('ag-html-guard-banner-host'), null, 'suspendAll 后须移除 HTML 防卡死横幅');
    assert.equal(previewHdr.querySelector('[data-testid="ag-file-preview-actions"]'), null, 'suspendAll 后须移除 .ag-fp-actions');
    assert.equal((winListeners.get('ag-host-theme-palette-change') || []).length, 0, 'dispose 后须清理 ag-host-theme-palette-change 监听');
    assert.equal((winListeners.get('ag-host-theme-config-updated') || []).length, 0, 'dispose 后须清理 ag-host-theme-config-updated 监听');

    // suspend 期间滞后返回的探针不得弹出横幅
    staleResolve({ ok: true, isHtml: true, risky: true, sizeBytes: 900 * 1024, maxLineBytes: 50000 });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(doc.getElementById('ag-html-guard-banner-host'), null);

    // resumeAll 恢复挂载
    gate2.resumeAll('test-resume');
    assert.ok(previewHdr.querySelector('[data-testid="ag-file-preview-actions"]'), 'resumeAll 后须恢复 .ag-fp-actions');
    gate2.suspendAll('cleanup');
  } finally {
    hub?.dispose?.();
    if (prevMark === undefined) delete globalThis.__AG_MARK_PLUGIN_NODE__;
    else globalThis.__AG_MARK_PLUGIN_NODE__ = prevMark;
  }
});

test('14. 真实 Chromium：跨明暗自定义 panelBg 高对比度配对（杜绝白字白底/黑字黑底）与 Shadow Host 作用域右键命中', (t) => {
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
    t.skip('未找到可用 Chromium/Edge 浏览器，跳过真实渲染对比度与 Shadow Host 验证');
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-contrast-'));
  try {
    const file = path.join(tmp, 'contrast.html');
    const cmUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/context-menu-hub.js')).href;
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8">
      <div data-testid="conversation-view"><a id="f1" href="file:///C:/repo/demo.html">demo.html</a></div>
      <div data-testid="file-preview-header" data-file-path="C:\\\\repo\\\\demo.md"></div>
      <div id="ag-context-insights-page"></div>
      <div data-testid="artifact-card" id="art-host"></div>
      <script src="${cmUrl}"></script>
      <script>
        (async () => {
          const check = (ok, msg) => { if (!ok) throw new Error(msg); };
          const parseRgb = (s) => { const m = String(s).match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
          const lum = (rgb) => {
            const [r, g, b] = rgb.map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

          let mode = 'dark_host_light_panel';
          const applyTokens = (node) => {
            check(node.isConnected === true, 'syncThemeTarget 调用时宿主节点须已挂载至 DOM');
            if (mode === 'dark_host_light_panel') {
              node.setAttribute('data-theme', 'dark');
              node.setAttribute('data-panel-tone', 'light');
              node.style.setProperty('--ag-custom-panel-bg', '#ffffff');
              node.style.setProperty('--ag-host-card', '#222225');
              node.style.setProperty('--ag-host-bg', '#18181b');
              node.style.setProperty('--ag-host-fg', '#ececef');
              node.style.setProperty('--ag-host-fg-secondary', '#d4d4d8');
              node.style.setProperty('--ag-host-fg-muted', '#a1a1aa');
              node.style.setProperty('--ag-host-border', '#3a3a40');
              node.style.setProperty('--ag-host-accent', '#60a5fa');
              node.style.setProperty('--ag-host-accent-text', '#93c5fd');
            } else {
              node.setAttribute('data-theme', 'light');
              node.setAttribute('data-panel-tone', 'dark');
              node.style.setProperty('--ag-custom-panel-bg', '#18181b');
              node.style.setProperty('--ag-host-card', '#f4f4f5');
              node.style.setProperty('--ag-host-bg', '#ffffff');
              node.style.setProperty('--ag-host-fg', '#18181b');
              node.style.setProperty('--ag-host-fg-secondary', '#3f3f46');
              node.style.setProperty('--ag-host-fg-muted', '#71717a');
              node.style.setProperty('--ag-host-border', '#d4d4d8');
              node.style.setProperty('--ag-host-accent', '#2563eb');
              node.style.setProperty('--ag-host-accent-text', '#1d4ed8');
            }
          };

          const hub = AGContextMenuHub.createContextMenuHub({
            document, window, lang: 'en', theme: 'dark',
            syncThemeTarget: applyTokens,
            onOpenLocalFile: async () => ({ ok: true }),
            onRevealLocalFile: async () => ({ ok: true }),
            onProbeLocalHtml: async () => ({ ok: true, isHtml: true, risky: true, sizeBytes: 900 * 1024, maxLineBytes: 50000 })
          });
          hub.start();

          // 1) 右键菜单 + 预览顶栏 + HTML 守卫横幅：暗宿主 + 亮 custom panelBg 对比度须 >= 7:1
          document.getElementById('f1').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 }));
          document.getElementById('f1').click();
          await new Promise((r) => setTimeout(r, 20));
          const checkContrast = (label, el) => {
            const cs = getComputedStyle(el);
            const r = ratio(parseRgb(cs.backgroundColor), parseRgb(cs.color));
            check(r >= 7, label + ' contrast too low: ' + r.toFixed(2) + ' (' + cs.color + ' on ' + cs.backgroundColor + ')');
          };
          const checkFgOnBg = (label, fgEl, bgEl) => {
            const bgCs = getComputedStyle(bgEl);
            const fgCs = getComputedStyle(fgEl);
            const r = ratio(parseRgb(bgCs.backgroundColor), parseRgb(fgCs.color));
            check(r >= 7, label + ' contrast too low: ' + r.toFixed(2) + ' (' + fgCs.color + ' on ' + bgCs.backgroundColor + ')');
          };
          const dlMenu = hub.getMenuHost().shadowRoot.querySelector('.ag-cm-menu');
          checkContrast('dark+light menu', dlMenu);
          checkFgOnBg('dark+light icon', hub.getMenuHost().shadowRoot.querySelector('.ag-cm-item-icon'), dlMenu);
          checkContrast('dark+light guard', hub.getHtmlGuardHost().shadowRoot.querySelector('.ag-html-guard-bar'));
          checkContrast('dark+light fp-btn', document.querySelector('.ag-fp-btn'));

          // 2) 切换为亮宿主 + 暗 custom panelBg：对比度同样须 >= 7:1
          mode = 'light_host_dark_panel';
          window.dispatchEvent(new Event('ag-host-theme-palette-change'));
          const ldMenu = hub.getMenuHost().shadowRoot.querySelector('.ag-cm-menu');
          checkContrast('light+dark menu', ldMenu);
          checkFgOnBg('light+dark icon', hub.getMenuHost().shadowRoot.querySelector('.ag-cm-item-icon'), ldMenu);
          checkContrast('light+dark guard', hub.getHtmlGuardHost().shadowRoot.querySelector('.ag-html-guard-bar'));
          checkContrast('light+dark fp-btn', document.querySelector('.ag-fp-btn'));
          hub.closeMenu();

          // 3) Shadow Host 作用域：#ag-context-insights-page 与 [data-testid="artifact-card"] 作为 Shadow Host 时右键命中
          const insSr = document.getElementById('ag-context-insights-page').attachShadow({ mode: 'open' });
          const insLink = document.createElement('a');
          insLink.href = 'file:///C:/repo/shadow-insights.ts';
          insLink.textContent = 'shadow-insights.ts';
          insSr.appendChild(insLink);
          insLink.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: 100, clientY: 100 }));
          check(hub.isMenuOpen(), '#ag-context-insights-page Shadow Host 内本地文件链接右键须弹出菜单');
          hub.closeMenu();

          const artSr = document.getElementById('art-host').attachShadow({ mode: 'open' });
          const artLink = document.createElement('span');
          artLink.setAttribute('data-file-path', 'C:\\\\repo\\\\artifact-shadow.md');
          artSr.appendChild(artLink);
          artLink.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: 100, clientY: 100 }));
          check(hub.isMenuOpen(), '[data-testid*="artifact"] Shadow Host 内本地文件链接右键须弹出菜单');

          hub.dispose();
          document.body.textContent = 'PASS';
        })().catch((e) => { document.body.textContent = e.stack || String(e); });
      </script>`);
    const dom = execFileSync(browser, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
      '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=1500',
      '--dump-dom', pathToFileURL(file).href
    ], { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8 });
  }
});

test('15. 全插件 6 处本地文件入口功能一致性：openContextInventoryItemById、三端桥接、FSP/精简查看器打开、文件雷达 Shadow DOM composedPath 穿透', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const http = require('node:http');
  const vm = require('node:vm');
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');

  const collector = require('../lib/meter-collector');
  const meterMain = require('../lib/meter-main');
  const { createLiveRequestHandler, ALLOWED_ROUTES, LIVE_CAPABILITIES } = require('../lib/live-host');
  const { createIdeBridge, IDE_BRIDGE_CAPABILITIES } = require('../lib/ide-bridge');
  const compactPane = require('../src/renderer/compact-right-pane');
  const core = require('../lib/meter-core');

  // 0) i18n-runtime 双份字节级一致校验
  const rtA = fs.readFileSync(path.join(__dirname, '..', 'i18n', 'i18n-runtime.js'));
  const rtB = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', 'i18n-runtime.js'));
  assert.equal(Buffer.compare(rtA, rtB), 0, 'i18n/i18n-runtime.js 与 src/i18n/i18n-runtime.js 必须保持字节完全一致');

  // 1) openContextInventoryItemById: 普通规则文档打开 + openLocalFileSafe 分级策略透传 + 伪造 ID 拒绝 + 零原始磁盘路径泄露
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pr1-r4-ctx-'));
  try {
    const geminiRoot = path.join(tmpRoot, '.gemini');
    const agentsRoot = path.join(tmpRoot, '.agents');
    const rulesDir = path.join(geminiRoot, 'config', 'rules');
    const mcpDir = path.join(geminiRoot, 'antigravity', 'mcp', 'demo_mcp');
    fs.mkdirSync(rulesDir, { recursive: true });
    fs.mkdirSync(mcpDir, { recursive: true });
    fs.mkdirSync(agentsRoot, { recursive: true });
    const mdFile = path.join(rulesDir, 'AGENTS.md');
    const jsonFile = path.join(mcpDir, 'tools.json');
    fs.writeFileSync(mdFile, '# User Rule\n', 'utf8');
    fs.writeFileSync(jsonFile, JSON.stringify({ name: 'demo' }), 'utf8');

    const inv = collector.collectContextEnvInventory({ force: true, geminiRoot, agentsRoot });
    const mdItem = (inv.memoryFiles || []).find((x) => x.name === 'AGENTS.md' && x.itemId);
    assert.ok(mdItem, '必须扫描到 config/rules/AGENTS.md 规则项');

    const spawned = [];
    const fakeSpawn = (cmd, args) => {
      spawned.push({ cmd, args });
      return { unref() {}, on() {} };
    };
    const openedPaths = [];
    const fakeShell = {
      openPath: async (p) => { openedPaths.push(p); return ''; }
    };

    const resMd = await collector.openContextInventoryItemById(mdItem.itemId, {
      platform: 'win32',
      electronShell: fakeShell,
      spawnProcess: fakeSpawn
    });
    assert.equal(resMd.ok, true);
    assert.equal(resMd.openedAsText, false);
    assert.equal(resMd.itemId, mdItem.itemId);
    assert.equal(openedPaths.length, 1);
    assert.equal(JSON.stringify(resMd).includes(tmpRoot), false, 'openContextInventoryItemById 绝不可向渲染层暴露真实磁盘绝对路径');

    // 验证当 openLocalFileSafe 返回 Tier 2 opened_as_text 时，openContextInventoryItemById 透传 openedAsText 并剥离全部原始路径
    const resAsText = await collector.openContextInventoryItemById(mdItem.itemId, {
      openLocalFileSafe: async (realPath, opts) => ({
        ok: true,
        status: 'opened_as_text',
        policy: { tier: 'script_as_text', realPath },
        targetPath: realPath,
        openedPath: realPath,
        mode: opts?.mode || 'default'
      })
    });
    assert.equal(resAsText.ok, true);
    assert.equal(resAsText.status, 'opened_as_text');
    assert.equal(resAsText.openedAsText, true);
    assert.equal(resAsText.tier, 'script_as_text');
    assert.equal(JSON.stringify(resAsText).includes(tmpRoot), false, '脚本文本降级返回对象同样不得暴露原始绝对路径');

    const resBad = await collector.openContextInventoryItemById('ctxfile_forged_deadbeef');
    assert.equal(resBad.ok, false);
    assert.equal(resBad.errorCode, 'unknown_item_id');
    assert.equal(resBad.status, 'unknown_item_id');

    // 安全路径防泄露回归：spawn 异常消息含绝对路径 / openLocalFileSafe 抛错含绝对路径，绝不得向渲染层回传任何磁盘路径
    const resSpawnErr = await collector.openContextInventoryItemById(mdItem.itemId, {
      platform: 'win32',
      spawnProcess: () => { throw new Error(`EACCES: permission denied ${mdFile}`); }
    });
    assert.equal(resSpawnErr.ok, false);
    assert.equal(resSpawnErr.status, 'open_failed');
    assert.equal(String(resSpawnErr.reason || '').includes(tmpRoot), false, 'spawn 失败 reason 不得回传原始磁盘路径');
    assert.equal(String(resSpawnErr.reason || '').includes('rules'), false, 'spawn 失败 reason 不得回传磁盘目录片段');
    assert.equal(JSON.stringify(resSpawnErr).includes(path.basename(tmpRoot)), false, 'spawn 失败响应整体不得包含临时根目录名');

    const resThrown = await collector.openContextInventoryItemById(mdItem.itemId, {
      openLocalFileSafe: async (realPath) => { throw new Error(`unexpected crash at ${realPath}`); }
    });
    assert.equal(resThrown.ok, false);
    assert.equal(resThrown.status, 'open_failed');
    assert.equal(resThrown.errorCode, 'open_failed');
    assert.equal(String(resThrown.reason || '').includes(tmpRoot), false, 'openLocalFileSafe 异常不得泄露原始磁盘路径');

    // 2) 三端桥接能力与路由对齐 (meter-main / modular-installer / live-host / ide-bridge / host-transport / main.js)
    const ipcHandlers = new Map();
    meterMain.registerMeterIpcHandlers({ handle(ch, fn) { ipcHandlers.set(ch, fn); } });
    const openCtxIpc = ipcHandlers.get('context-meter:open-context-item');
    assert.equal(typeof openCtxIpc, 'function', 'meter-main 必须注册 context-meter:open-context-item');
    await assert.rejects(
      () => openCtxIpc({ senderFrame: { url: 'https://evil.example/' } }, { itemId: mdItem.itemId }),
      /仅允许本机主聊天窗口/
    );

    assert.ok(ALLOWED_ROUTES.includes('/open-context-item'), 'live-host ALLOWED_ROUTES 必须包含 /open-context-item');
    assert.equal(LIVE_CAPABILITIES.openContextItem, true, 'live-host LIVE_CAPABILITIES 必须声明 openContextItem: true');
    assert.equal(IDE_BRIDGE_CAPABILITIES.openContextItem, true, 'ide-bridge 必须声明 openContextItem: true');

    const secret = 'r4-open-ctx-secret';
    const origin = 'http://127.0.0.1:45678';
    const liveSrv = http.createServer(createLiveRequestHandler({
      secret,
      getAllowedOrigins: () => new Set([origin])
    }));
    await new Promise((r) => liveSrv.listen(0, '127.0.0.1', r));
    try {
      const port = liveSrv.address().port;
      const resp = await fetch(`http://127.0.0.1:${port}/open-context-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, 'x-ag-context-token': secret },
        body: JSON.stringify({ itemId: 'ctxfile_nonexistent_1234' })
      });
      assert.equal(resp.status, 200);
      const body = await resp.json();
      assert.equal(body.ok, false);
      assert.equal(body.errorCode, 'unknown_item_id');
    } finally {
      await new Promise((r) => liveSrv.close(() => r()));
    }

    const ideBridge = createIdeBridge({
      ...isolatedIdeOptions(bridgeProfile.homeDir),
      openLocalFileSafe: async (realPath, opts) => ({
        ok: true,
        status: 'opened_as_text',
        policy: { tier: 'script_as_text', realPath },
        targetPath: realPath,
        openedPath: realPath,
        mode: opts?.mode || 'default'
      })
    });
    const ideOpenRes = await ideBridge.dispatch('/open-context-item', { itemId: mdItem.itemId, mode: 'default' });
    assert.equal(ideOpenRes.ok, true);
    assert.equal(ideOpenRes.openedAsText, true);
    assert.equal(JSON.stringify(ideOpenRes).includes(tmpRoot), false, 'ide-bridge /open-context-item 不得向渲染层泄露磁盘路径');

    const modInstallerSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'modular-installer.js'), 'utf8');
    assert.ok(modInstallerSrc.includes('openContextItem:'), 'modular-installer preload 必须暴露 openContextItem');
    assert.ok(modInstallerSrc.includes('context-meter:open-context-item'), 'modular-installer preload 必须调用 context-meter:open-context-item');
    const htSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'host-transport.js'), 'utf8');
    assert.ok(htSrc.includes("'/open-context-item': 'openContextItem'"), 'host-transport 必须映射 /open-context-item -> openContextItem');
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
    assert.ok(mainSrc.includes('async function openContextInventoryItemFromBackend'), 'main.js 必须实现 openContextInventoryItemFromBackend');

    // 3) Compact Right Pane Context File Viewer: ag-compact-file-viewer-open & openCurrent() 反馈与零 innerHTML 隔离
    let openCalls = [];
    let ideJumpCalls = 0;
    const fvCtrl = compactPane.createContextFileViewerController({
      readContextItem: async (id) => ({ ok: true, itemId: id, name: 'guard.js', ext: '.js', content: 'console.log(1);', truncated: false }),
      openContextItemInIde: async () => { ideJumpCalls += 1; return null; },
      openContextItem: async (id, mode) => {
        openCalls.push({ id, mode });
        if (openCalls.length === 1) return { ok: true, status: 'opened_as_text', openedAsText: true };
        if (openCalls.length === 2) return { ok: false, status: 'executable_blocked' };
        return { ok: false, status: 'not_found' };
      }
    });
    await fvCtrl.open({ itemId: 'ctx_1', label: 'guard.js', sessionId: 's1' });
    assert.equal(ideJumpCalls, 1, '点击条目打开查看器时仅探测 IDE 跳转，不直接触发外部文件打开');
    assert.equal(openCalls.length, 0, '点击条目打开内联查看器时绝不可误触 openContextItem');

    await fvCtrl.openCurrent();
    assert.equal(openCalls.length, 1);
    assert.equal(fvCtrl.getState().openStatus, 'opened_as_text');

    const createdNodes = [];
    const mkMini = (tag) => {
      const attrs = new Map();
      const ls = new Map();
      const n = {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        children: [],
        childNodes: [],
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        appendChild: (ch) => { n.childNodes.push(ch); if (ch?.tagName) n.children.push(ch); return ch; },
        addEventListener: (t, fn) => { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
        dispatchEvent: (ev) => { for (const fn of (ls.get(ev.type) || [])) fn(ev); }
      };
      createdNodes.push(n);
      return n;
    };
    const miniDoc = { createElement: mkMini, createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }) };
    let onOpenClicks = 0;
    compactPane.renderContextFileViewerDom(
      miniDoc,
      fvCtrl.getState(),
      compactPane.getCopy('zh-CN'),
      'zh-CN',
      { onBack: () => {}, onReveal: () => {}, onOpen: () => { onOpenClicks += 1; } }
    );
    const openBtnNode = createdNodes.find((n) => n.getAttribute('data-testid') === 'ag-compact-file-viewer-open');
    const fbNode = createdNodes.find((n) => n.getAttribute('data-testid') === 'ag-compact-file-viewer-open-feedback');
    assert.ok(openBtnNode, 'Compact File Viewer 必须渲染 data-testid="ag-compact-file-viewer-open" 按钮');
    assert.ok(fbNode && fbNode.textContent.includes('纯文本安全打开'), '脚本文本降级打开须展示本地化纯文本提示');
    openBtnNode.dispatchEvent({ type: 'click', stopPropagation: () => {} });
    assert.equal(onOpenClicks, 1);

    await fvCtrl.openCurrent();
    assert.equal(fvCtrl.getState().openStatus, 'executable_blocked');
    await fvCtrl.openCurrent();
    assert.equal(fvCtrl.getState().openStatus, 'file_not_found');

    // 4) Audit Widgets File Radar: data-ag-file-path 属性写入且保留左键展开
    const auditSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'audit-widgets.js'), 'utf8');
    assert.ok(auditSrc.includes("row.setAttribute('data-ag-file-path', f.path.trim())"), 'audit-widgets File Radar 行须写入 data-ag-file-path');

    // 5) Full Session Panel + Context Menu Hub Shadow DOM composedPath 穿透真实 Chromium 验证
    const browser = [
      process.env.AG_CM_TEST_BROWSER, process.env.AG_TEST_BROWSER_PATH,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
    ].find((file) => file && fs.existsSync(file));
    assert.ok(browser, '需要系统 Chromium/Edge 执行真实 Shadow DOM 集成验证');
    const coreUrl = pathToFileURL(path.resolve(__dirname, '../lib/meter-core.js')).href;
    const i18nUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/i18n.js')).href;
    const fspUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/full-session-panel.js')).href;
    const hubUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/context-menu-hub.js')).href;
    const htmlFile = path.join(tmpRoot, 'r4-surfaces.html');
    fs.writeFileSync(htmlFile, `<!doctype html><html><body>
      <div id="ag-context-meter" data-ag-ws-owned="true"></div>
      <script src="${coreUrl}"></script>
      <script src="${i18nUrl}"></script>
      <script src="${fspUrl}"></script>
      <script src="${hubUrl}"></script>
      <script>
        (async () => {
          const check = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };
          const host = document.getElementById('ag-context-meter');
          const sr = host.attachShadow({ mode: 'open' });
          sr.innerHTML = '<section id="panel"><div id="ctx-file-radar-list"><div class="ctx-radar-row" data-ag-file-path="C:\\\\work\\\\radar-script.py"><span id="radar-child">radar-script.py</span></div><div class="ctx-radar-row" data-ag-file-path="/workspace/project/hook.sh"><span id="radar-posix">hook.sh</span></div></div><div id="fsp-root"><div id="fsp-grid"></div><aside id="fsp-drawer"><div class="fsp-dh"></div><div class="fsp-dtree"><span class="fsp-dmode"></span><div class="fsp-dcrumb"></div></div><div class="fsp-db"></div></aside></div></section>';

          // A) Shadow DOM composedPath 右键穿透：File Radar [data-ag-file-path]（含非 /Users 根的 POSIX 路径）与 FSP [data-fsp-pv-path]
          const openedFromMenu = [];
          const hub = window.AGContextMenuHub.createContextMenuHub({
            document, window, lang: 'en', platform: 'win32',
            onOpenLocalFile: async (uri, mode) => { openedFromMenu.push({ uri, mode }); return { ok: true, status: 'opened_as_text' }; },
            onRevealLocalFile: async () => ({ ok: true })
          });
          hub.start();

          const radarChild = sr.querySelector('#radar-child');
          radarChild.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: 60, clientY: 60 }));
          check(hub.isMenuOpen(), 'Shadow DOM #panel 内 File Radar [data-ag-file-path] 右键须穿透弹出菜单');
          const menuOpenBtn = hub.getMenuHost().shadowRoot.querySelector('[data-testid="ag-cm-open-default"]');
          check(menuOpenBtn && menuOpenBtn.textContent.includes('plain text'), '.py 脚本在 File Radar 右键菜单中须提示以纯文本打开');
          menuOpenBtn.click();
          await new Promise((r) => setTimeout(r, 15));
          check(openedFromMenu.length === 1 && openedFromMenu[0].uri.includes('radar-script.py') && openedFromMenu[0].mode === 'default', 'File Radar 右键菜单须走统一安全打开通道');
          hub.closeMenu();

          const radarPosix = sr.querySelector('#radar-posix');
          radarPosix.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: 64, clientY: 64 }));
          check(hub.isMenuOpen(), 'Shadow DOM #panel 内 POSIX /workspace/... 显式本地路径右键同样须穿透弹出菜单');
          hub.closeMenu();

          // B) Full Session Panel 文件抽屉与注入项抽屉安全打开 + 打开方式 + 反馈映射 + 右键菜单穿透
          const fspOpenFileCalls = [];
          const fspOpenCtxCalls = [];
          let fileScenario = 'as_text';
          let injScenario = 'as_text';
          const fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
            getShadowRoot: () => sr,
            getHostEl: () => host,
            getPanelEl: () => sr.querySelector('#panel'),
            t: (k, v) => (typeof tForLang === 'function' ? tForLang('en', k, v) : k),
            getLang: () => 'en',
            getCore: () => window.__AGContextMeterCore,
            readSessionFile: async () => ({ ok: true, name: 'hook.js', ext: '.js', content: 'const a = 1;', truncated: false }),
            revealLocalFile: async () => ({ ok: true }),
            openLocalFile: async (fp, mode) => {
              fspOpenFileCalls.push({ fp, mode });
              if (mode === 'open_with') return { ok: true, status: 'open_with_invoked' };
              if (fileScenario === 'as_text') return { ok: true, status: 'opened_as_text', openedAsText: true };
              if (fileScenario === 'blocked') return { ok: false, status: 'executable_blocked' };
              return { ok: false, status: 'not_found' };
            },
            readContextItem: async (id) => ({ ok: true, itemId: id, name: 'guard.py', ext: '.py', content: 'print(1)', truncated: false }),
            revealContextItem: async () => ({ ok: true }),
            openContextItem: async (id, mode) => {
              fspOpenCtxCalls.push({ id, mode });
              if (injScenario === 'as_text') return { ok: true, status: 'opened_as_text', openedAsText: true };
              return { ok: false, status: 'executable_blocked' };
            }
          });
          fspCtrl.mount();
          fspCtrl.updateData({
            session: { id: 's-r4', title: 'R4', model: 'gemini', contextLimit: 100000, usedTokens: 1000 },
            timeline: {
              fileActivities: [{ basename: 'hook.js', path: 'C:\\\\work\\\\hook.js', primaryKind: 'write', addedLines: 1, removedLines: 0, readCount: 0, writeCount: 1, testStatus: 'read_only', operations: [] }]
            }
          });

          // 打开文件抽屉 (file:C:\work\hook.js)
          fspCtrl.applyAction('file:C:\\\\work\\\\hook.js', { openDrawer: true });
          await new Promise((r) => setTimeout(r, 25));
          const fspOpenBtn = sr.querySelector('[data-testid="fsp-file-open"]');
          const fspOpenWithBtn = sr.querySelector('[data-testid="fsp-file-open-with"]');
          const fspActionsBar = sr.querySelector('[data-testid="fsp-file-actions"]');
          check(fspOpenBtn && fspOpenWithBtn, 'FSP 文件抽屉须同时渲染 fsp-file-open 与 fsp-file-open-with');
          check(fspActionsBar.getAttribute('data-ag-file-path') === 'C:\\\\work\\\\hook.js', 'FSP 文件操作栏须标注 data-ag-file-path');

          // 右键点击 FSP 按钮 [data-fsp-pv-path] 穿透 Shadow DOM 弹出统一文件右键菜单
          fspOpenBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: 80, clientY: 80 }));
          check(hub.isMenuOpen(), 'Shadow DOM #fsp-root 内 [data-fsp-pv-path] 右键须穿透弹出菜单');
          hub.closeMenu();

          const checkResult = (type, source) => {
            const slots = sr.querySelectorAll('#fsp-drawer .fsp-pv-feedback-slot[role="status"]');
            check(slots.length === 1 && slots[0].textContent.includes('plain text'), type + ' status');
            check(sr.querySelectorAll('#fsp-drawer .fsp-pv-toast').length === 1, type + ' one message');
            if (source) check(sr.querySelector('#fsp-drawer .fsp-pv-box') === source, type + ' no source repaint');
          };
          const originalSource = sr.querySelector('#fsp-drawer .fsp-pv-box');
          check(originalSource, 'file source expanded');
          // 点击 fsp-file-open (纯文本降级) -> 反馈校验
          fspOpenBtn.click();
          await new Promise((r) => setTimeout(r, 25));
          check(fspOpenFileCalls.length === 1 && fspOpenFileCalls[0].mode === 'default', 'fsp-file-open 须以 default 模式调用 openLocalFile');
          checkResult('expanded file', originalSource);

          // 点击 fsp-file-open-with -> 反馈校验
          fspOpenWithBtn.click();
          await new Promise((r) => setTimeout(r, 25));
          check(fspOpenFileCalls.length === 2 && fspOpenFileCalls[1].mode === 'open_with', 'fsp-file-open-with 须以 open_with 模式调用 openLocalFile');

          // 点击 fsp-file-open (可执行拦截) -> 反馈校验
          fileScenario = 'blocked';
          fspOpenBtn.click();
          await new Promise((r) => setTimeout(r, 25));
          check(sr.querySelector('#fsp-drawer .fsp-pv-toast')?.textContent.includes('blocked'), 'FSP 可执行文件被拦须反馈阻止提示');

          // 折叠源码预览后点击打开，且触发抽屉数据刷新重绘，反馈槽须在 2.6s 内保持不丢失
          sr.querySelector('[data-testid="fsp-file-toggle-preview"]').click();
          await new Promise((r) => setTimeout(r, 20));
          fileScenario = 'as_text';
          sr.querySelector('[data-testid="fsp-file-open"]').click();
          await new Promise((r) => setTimeout(r, 25));
          checkResult('collapsed file');
          const fbSlotBefore = sr.querySelector('[data-testid="fsp-file-feedback"]');
          check(fbSlotBefore?.querySelector('.fsp-pv-toast')?.textContent.includes('plain text'), '折叠源码预览时反馈须渲染在 fsp-file-feedback 槽内');
          fspCtrl.updateData({
            session: { id: 's-r4', title: 'R4', model: 'gemini', contextLimit: 100000, usedTokens: 1200 },
            timeline: {
              fileActivities: [{ basename: 'hook.js', path: 'C:\\\\work\\\\hook.js', primaryKind: 'write', addedLines: 5, removedLines: 0, readCount: 1, writeCount: 2, testStatus: 'read_only', operations: [] }]
            }
          });
          await new Promise((r) => setTimeout(r, 20));
          const fbSlotAfter = sr.querySelector('[data-testid="fsp-file-feedback"]');
          check(fbSlotAfter && fbSlotAfter !== fbSlotBefore, '遥测更新须真实触发抽屉 DOM 重绘');
          check(fbSlotAfter.querySelector('.fsp-pv-toast')?.textContent.includes('plain text'), '折叠态抽屉因遥测重绘后 2.6s 反馈提示不得消失');

          // 打开上下文注入项抽屉 (inj:ctx_guard_py)
          fspCtrl.openInjectedItemPreview({ itemId: 'ctx_guard_py', kind: 'rule', name: 'guard.py', scope: 'user' });
          await new Promise((r) => setTimeout(r, 25));
          const fspInjOpenBtn = sr.querySelector('[data-testid="fsp-inj-open"]');
          check(fspInjOpenBtn, 'FSP 注入项抽屉须渲染 fsp-inj-open 按钮');
          const injectedSource = sr.querySelector('#fsp-drawer .fsp-pv-box');
          check(injectedSource, 'injected source expanded');
          fspInjOpenBtn.click();
          await new Promise((r) => setTimeout(r, 25));
          check(fspOpenCtxCalls.length === 1 && fspOpenCtxCalls[0].id === 'ctx_guard_py', 'fsp-inj-open 须调用 openContextItem(iid)');
          checkResult('injected item', injectedSource);

          fspCtrl.dispose();
          hub.dispose();
          document.body.textContent = 'PASS';
        })().catch((e) => { document.body.textContent = e.stack || String(e); });
      </script></body></html>`, 'utf8');

    const dom = execFileSync(browser, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
      '--user-data-dir=' + path.join(tmpRoot, 'prof'), '--virtual-time-budget=2000',
      '--dump-dom', pathToFileURL(htmlFile).href
    ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0, 500), 'PASS');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 8 });
  }
});

test('16. Finder 只选中应用包和父目录，异步启动失败不能报成功', async () => {
  const { EventEmitter } = require('node:events');
  const { openLocalFileSafe } = require('../lib/meter-file-reveal');
  const calls = [];
  const mac = {
    platform: 'darwin',
    fs: {
      lstatSync: () => ({ isSymbolicLink: () => false }),
      statSync: p => {
        if (p.endsWith('/missing.md')) throw Object.assign(new Error(), { code: 'ENOENT' });
        return { isDirectory: () => true };
      },
      realpathSync: p => p
    },
    spawnProcess(cmd, args, options) {
      calls.push([cmd, args, options.shell]);
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('spawn'));
      return child;
    }
  };
  const app = '/Applications/Test.app';
  assert.equal((await openLocalFileSafe(app, mac)).status, 'executable_blocked');
  for (const mode of ['open_with', 'openWith']) {
    const out = await openLocalFileSafe(app, { ...mac, mode });
    assert.equal(out.status, 'revealed_for_open_with');
    assert.deepEqual(calls.at(-1), ['open', ['-R', app], false]);
  }
  await revealLocalFileInManager(app + '/missing.md', mac);
  assert.deepEqual(calls.at(-1), ['open', ['-R', app], false]);
  const broken = {
    ...mac,
    fs: { ...mac.fs, statSync: () => ({ isDirectory: () => false }) },
    spawnProcess() {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('error', new Error('private test path')));
      return child;
    }
  };
  for (const action of [
    () => openLocalFileSafe('/test/doc.md', broken),
    () => openLocalFileSafe('/test/example.sh', broken),
    () => openLocalFileSafe('/test/page.html', { ...broken, mode: 'browser_html' }),
    () => openLocalFileSafe('/test/doc.md', { ...broken, mode: 'open_with' }),
    () => revealLocalFileInManager('/test/doc.md', broken)
  ]) {
    const result = await action();
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'spawn_failed');
  }
});

test('17. 路径链不可验证时停止，循环、过深和 realpath 异常均不降级放行', async () => {
  const { openLocalFileSafe, probeLocalHtmlRisk } = require('../lib/meter-file-reveal');
  const target = 'C:\\fixture\\file.html';
  for (const scenario of ['stat', 'readlink', 'cycle', 'depth', 'realpath']) {
    let accessed = 0;
    let hops = 0;
    const fail = () => { throw Object.assign(new Error('fixture'), { code: 'EACCES' }); };
    const options = {
      platform: 'win32',
      fs: {
        lstatSync(p) {
          if (scenario === 'stat') fail();
          return { isSymbolicLink: () => scenario !== 'realpath' && !p.endsWith('.html') };
        },
        readlinkSync(p) {
          if (scenario === 'readlink') fail();
          return scenario === 'depth' ? 'C:\\chain' + ++hops : p;
        },
        realpathSync: scenario === 'realpath' ? fail : p => p,
        statSync() { accessed++; return { isDirectory: () => false, size: 1 }; }
      },
      spawnProcess() { accessed++; }
    };
    for (const action of [openLocalFileSafe, revealLocalFileInManager, probeLocalHtmlRisk]) {
      assert.equal((await action(target, options)).ok, false, scenario);
    }
    assert.equal(accessed, 0, scenario);
  }
});

test('18. 真实扫描编号保留文件名、仅在规则目录开放脚本纯文本打开、IDE 自动跳转不调用外部程序', async t => {
  const collector = require('../lib/meter-collector');
  const { createIdeBridge } = require('../lib/ide-bridge');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-open-id-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const geminiRoot = path.join(root, '.gemini');
  const dir = path.join(geminiRoot, 'config', 'rules');
  fs.mkdirSync(dir, { recursive: true });
  const rules = ['note.md', 'note.md#2.md', 'Can Do.md', 'Can%20Do.md', 'rule.js', 'rule.py', 'rule.sh'];
  for (const name of [...rules, 'blocked.exe']) fs.writeFileSync(path.join(dir, name), 'fixture');
  const inv = collector.collectContextEnvInventory({ geminiRoot, force: true });
  const getId = name => inv.memoryFiles.find(it => it.name === name)?.itemId;
  const calls = [];
  const opts = {
    platform: process.platform,
    plainTextEditor: 'editor',
    electronShell: {
      openPath(p) { calls.push(['open', p]); return ''; },
      showItemInFolder(p) { calls.push(['select', p]); }
    },
    spawnProcess(cmd, args) { calls.push([cmd, ...args]); return { unref() {} }; }
  };
  assert.equal(getId('blocked.exe'), undefined);
  for (const name of rules) {
    const id = getId(name);
    assert.ok(id, name);
    const actual = fs.realpathSync(path.join(dir, name));
    const opened = await collector.openContextInventoryItemById(id, opts);
    assert.equal(opened.ok, true, name);
    if (name.endsWith('.md')) {
      assert.deepEqual(calls.at(-1), ['open', actual]);
      const revealed = await collector.revealContextInventoryItemById(id, opts);
      assert.deepEqual(calls.at(-1), ['select', actual]);
      assert.equal(JSON.stringify(revealed).includes(path.basename(root)), false);
    } else {
      assert.equal(opened.status, 'opened_as_text');
      assert.deepEqual(calls.at(-1), process.platform === 'darwin' ? ['open', '-t', actual] : ['editor', actual]);
      assert.equal(collector.readContextInventoryItemById(id).errorCode, 'unsupported_extension');
      assert.equal((await collector.openContextInventoryItemById(id, { ...opts, mode: 'open_with' })).ok, false);
    }
  }
  const itemId = getId('note.md');
  let external = 0;
  let internal = 0;
  const deps = { ...isolatedIdeOptions(bridgeProfile.homeDir), openLocalFileSafe: () => { external++; return { ok: true, status: 'file_opened' }; } };
  const noEditor = createIdeBridge(deps);
  assert.equal((await noEditor.dispatch('/open-context-item', { itemId })).ok, false);
  assert.equal(external, 0);
  const ide = createIdeBridge({ ...deps, openContextItem() { internal++; return true; } });
  assert.equal((await ide.dispatch('/open-context-item', { itemId })).openedInEditor, true);
  assert.equal((await ide.dispatch('/open-context-item', { itemId, mode: 'default', preferExternal: true })).status, 'file_opened');
  assert.deepEqual([internal, external], [1, 1]);
});

test('19. IDE 和扫描项只返回白名单状态，异常、路径、参数和未知字段不透传', async () => {
  const { createIdeBridge } = require('../lib/ide-bridge');
  for (const throws of [false, true]) {
    const secret = '/fixture/private.md';
    const op = () => {
      if (throws) throw new Error(secret);
      return { ok: false, status: secret, policy: { tier: secret, realPath: secret }, url: secret,
        args: [secret], errorCode: secret, reason: 'private_filename', mode: secret, itemId: secret, name: secret };
    };
    const bridge = createIdeBridge({
      ...isolatedIdeOptions(bridgeProfile.homeDir),
      openLocalFileSafe: op, revealLocalFileInManager: op, probeLocalHtmlRisk: op, openContextInventoryItemById: op
    });
    for (const route of ['/reveal-local-file', '/open-local-file', '/probe-local-html', '/open-context-item']) {
      const result = await bridge.dispatch(route, { uri: secret, mode: 'default', preferExternal: true });
      assert.equal(result.ok, false);
      assert.doesNotMatch(JSON.stringify(result), /private|fixture/);
      assert.ok(result.errorCode || result.reason, route);
    }
  }
});

test('generated preload forwards file actions and both context item signatures', () => {
  const { generateMeterPreloadCode } = require('../lib/modular-installer');
  const calls = [];
  let api;
  require('node:vm').runInNewContext(generateMeterPreloadCode(), {
    electron_1: {
      contextBridge: { exposeInMainWorld(name, methods) {
        assert.equal(name, 'contextMeterAPI');
        api = methods;
      } },
      ipcRenderer: { invoke: (channel, payload) => calls.push([channel, { ...payload }]) }
    }
  });
  const file = { uri: 'file:///workspace/note.txt' };
  api.probeLocalHtml(file);
  api.openLocalFile(file);
  api.openContextItem('note');
  api.openContextItem('note', 'open_with');
  api.openContextItem({ itemId: 'note', mode: 'default', preferExternal: true });
  assert.deepEqual(calls, [
    ['context-meter:probe-local-html', file],
    ['context-meter:open-local-file', file],
    ['context-meter:open-context-item', { itemId: 'note', mode: 'default' }],
    ['context-meter:open-context-item', { itemId: 'note', mode: 'open_with' }],
    ['context-meter:open-context-item', { itemId: 'note', mode: 'default', preferExternal: true }]
  ]);
});

test('sidebar rescue clears both panel models from another conversation and only the two reopen keys', async () => {
  const layout = () => ({ conversationPanes: { active: {}, frozen: { tabs: [{ id: 'long-html' }] } }, customViewPanes: { browser: {} } });
  const state = {
    sidePanel: layout(), sidePanelV2: { ...layout(), overviewPanelOpen: { active: true } },
    inputDrafts: { drafts: { frozen: { text: 'keep' } } }, trajectorySummaries: { frozen: {} }
  };
  const keys = new Map([['aux-pane-session', 'old'], ['aux-pane-v2-session', 'new'],
    ['conversation-input-drafts', 'safe'], ['layout', 'unrelated']]);
  const store = {
    getState: () => state,
    dispatch({ type, payload }) {
      if (type === 'sidePanelV2/setOverviewPanelOpen') {
        state.sidePanelV2.overviewPanelOpen[payload.cascadeId] = payload.open;
        return;
      }
      assert.equal(type, 'sidePanelV2/clearTree');
      const scope = payload.panelScope;
      for (const panel of [state.sidePanel, state.sidePanelV2]) {
        if (scope.kind === 'cascadeId') delete panel.conversationPanes[scope.cascadeId];
        else delete panel.customViewPanes[scope.viewId];
      }
    }
  };
  const calls = [];
  const win = {
    nativeStorage: {
      getItems() { throw new Error('unrelated settings must never be enumerated'); },
      updateItems: async change => { calls.push(change); }
    },
    localStorage: { getItem: key => keys.get(key) ?? null, removeItem: key => keys.delete(key) }
  };
  const result = await AGContextMenuHub.resetHostSidePanels(win, store);
  assert.equal(result.kind, 'done');
  assert.deepEqual(calls, [{ 'aux-pane-session': null, 'aux-pane-v2-session': null }]);
  assert.deepEqual([...keys], [['conversation-input-drafts', 'safe'], ['layout', 'unrelated']]);
  assert.deepEqual(state.sidePanelV2.conversationPanes, {});
  assert.deepEqual(state.sidePanel.customViewPanes, {});
  assert.equal(state.sidePanelV2.overviewPanelOpen.active, false);
  assert.equal(state.inputDrafts.drafts.frozen.text, 'keep');
  assert.deepEqual(state.trajectorySummaries, { frozen: {} });
});

test('sidebar rescue reports partial or unsupported hosts without broad storage clearing', async () => {
  const calls = [];
  const reset = AGContextMenuHub.resetHostSidePanels;
  assert.equal((await reset({}, null)).kind, 'unsupported');
  const web = { localStorage: {
    getItem: key => key === 'aux-pane-session' && !calls.includes(key) ? '{}' : null,
    removeItem: key => calls.push(key)
  } };
  assert.equal((await reset(web, null)).kind, 'restart');
  assert.deepEqual(calls, ['aux-pane-session']);
  const native = { nativeStorage: { updateItems: async () => { throw new Error('unavailable'); } } };
  assert.equal((await reset(native, null)).kind, 'failed');
  const stale = { getState: () => ({ sidePanelV2: { conversationPanes: { frozen: {} } } }), dispatch() {} };
  assert.equal((await reset({ nativeStorage: { updateItems: async () => {} } }, stale)).kind, 'restart');
});

test('built sidebar rescue requires confirmation and supports Escape, cancellation and a single outstanding reset', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, bridgeProfile.homeDir, function setup() {
    window.resets = [];
    window.nativeStorage = {
      updateItems: change => { resets.push(change); return new Promise(resolve => { window.completeReset = resolve; }); }
    };
    localStorage.setItem('aux-pane-v2-session', JSON.stringify({ conversationPanes: { frozen: { tabs: [{ id: 'oversized' }] } } }));
    localStorage.setItem('conversation-input-drafts', 'keep');
  });
  if (!page) return;
  const { evaluate, click, waitFor, key } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.getElementById("ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-sidebar")');
  await evaluate(`window.ns=document.getElementById('ag-cm-host-settings-page').shadowRoot;
    ns.getElementById('ag-ns-flat-tab-sidebar').click();
    window.rescue=ns.getElementById('ag-ns-btn-panel-rescue');
    window.modal=ns.getElementById('ag-ns-panel-rescue-dialog');
    window.abortReset=ns.getElementById('ag-ns-panel-rescue-cancel');
    window.applyReset=ns.getElementById('ag-ns-panel-rescue-apply');
    window.note=ns.getElementById('ag-ns-panel-rescue-status');`);
  await waitFor('rescue?.offsetWidth');
  await click('rescue');
  await waitFor('modal.open && ns.activeElement===abortReset');
  assert.match(await evaluate('modal.textContent'), /Computer Use.*(?:侧栏对话窗口|側欄對話視窗|sidebar conversations)/);
  await key('Escape');
  await waitFor('!modal.open');
  await click('rescue');
  await click('abortReset');
  assert.deepEqual(await evaluate('resets'), []);
  assert.ok(await evaluate('localStorage.getItem("aux-pane-v2-session")'));
  await click('rescue');
  await click('applyReset');
  await waitFor('!modal.open && rescue.disabled && !!window.completeReset');
  await evaluate('rescue.click();applyReset.click();completeReset();true');
  await waitFor('!rescue.disabled && note.dataset.state==="restart"');
  assert.deepEqual(await evaluate('resets'), [{ 'aux-pane-session': null, 'aux-pane-v2-session': null }]);
  assert.equal(await evaluate('localStorage.getItem("aux-pane-v2-session")'), null);
  assert.equal(await evaluate('localStorage.getItem("conversation-input-drafts")'), 'keep');
});

test('context-menu-hub defers preview header sync while document.hidden === true and flushes once on visibilitychange', async () => {
  const visListeners = [];
  let observerCb = null;
  let queryCalls = 0;
  const fakeDoc = {
    hidden: false,
    body: { nodeType: 1 },
    documentElement: { dataset: {} },
    addEventListener(type, fn) { if (type === 'visibilitychange') visListeners.push(fn); },
    removeEventListener(type, fn) {
      if (type !== 'visibilitychange') return;
      const i = visListeners.indexOf(fn);
      if (i >= 0) visListeners.splice(i, 1);
    },
    querySelectorAll() { queryCalls += 1; return []; },
    querySelector() { return null; }
  };
  const fakeWin = {
    MutationObserver: class FakeMO {
      constructor(cb) { observerCb = cb; }
      observe() {}
      disconnect() {}
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const hub = AGContextMenuHub.createContextMenuHub({
    document: fakeDoc,
    window: fakeWin,
    fileLinkContextMenuEnabled: true,
    panelRescueButtonPosition: 'off'
  });
  hub.start();
  assert.equal(typeof observerCb, 'function');
  assert.equal(visListeners.length, 1);
  const callsAfterStart = queryCalls;

  // Mutate while hidden: MUST NOT schedule sync timer or scan DOM
  fakeDoc.hidden = true;
  observerCb([{ target: { nodeType: 1, closest: () => null } }]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(queryCalls, callsAfterStart, 'hidden document must defer preview header DOM sync');

  // Restore visibility: visibilitychange MUST flush deferred sync once
  fakeDoc.hidden = false;
  for (const fn of [...visListeners]) fn();
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(queryCalls > callsAfterStart, 'visibilitychange back to visible must flush deferred preview header sync');

  hub.dispose();
  assert.equal(visListeners.length, 0, 'dispose must unregister visibilitychange listener');
});

test('Wave R1: real Chromium sidebar-rescue native nav parity (transparent borderless <=500 weight) + PDF/MD zero-hijack across click/dblclick/contextmenu', (t) => {
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\docs\\paper.pdf'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\C# Projects\\guide.pdf'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\C# Projects\\guide.pdf#page=2'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\ws\\notes#1.md'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\ws\\v1.2#draft.pdf'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('file:///D:/docs/paper.pdf#page=2'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('file:///D:/C%23%20Projects/paper.pdf#page=2'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('file:///D:/docs/a%231.PDF?dl=1'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('notes/guide.md'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('notes/doc.mdx'), true);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\C# Projects\\notes.txt#ref.pdf'), false);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\docs\\report.pdf.exe'), false);
  assert.equal(AGContextMenuHub.isNativePassthroughFile('D:\\docs\\index.html'), false);

  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].find(p => p && fs.existsSync(p));
  if (!browser) { t.skip('No Chromium/Edge available'); return; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r1-cm-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const htmlFile = path.join(tmp, 'r1-cm.html');
  const hubUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/context-menu-hub.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8">
    <style>
      body { margin: 0; background: #f9f5d7; color: #3c3836; font-family: system-ui, sans-serif; }
      .nav-row { width: 220px; }
      .native-nav-btn {
        display: flex; align-items: center; gap: 8px; width: 100%;
        padding: 6px 10px; border: 0; border-radius: 6px;
        background: transparent; color: #504945; font-size: 13px; font-weight: 400; line-height: 20px; height: 32px;
      }
    </style>
    <aside>
      <div data-testid="sidebar-navigation-items" id="nav-items">
        <div class="nav-row">
          <button type="button" data-testid="plugins-button" class="native-nav-btn bg-transparent">
            <svg width="16" height="16"></svg><span class="truncate">插件</span>
          </button>
        </div>
      </div>
      <div id="conv-parent"><div data-testid="conversation-list-sidebar"></div></div>
    </aside>
    <main data-testid="conversation-view">
      <a id="chat-pdf" href="file:///D:/docs/spec.pdf#page=2">spec.pdf</a>
      <a id="chat-md" href="file:///D:/docs/README.md">README.md</a>
      <a id="chat-html" href="file:///D:/docs/demo.html">demo.html</a>
    </main>
    <section data-testid="tab-file-tree-sidebar" id="tree">
      <div role="treeitem" id="tree-pdf" data-file-path="D:/docs/manual.pdf"><span data-testid="file-tree-node-icon"></span><span>manual.pdf</span></div>
      <div role="treeitem" id="tree-pdf-rel"><span data-testid="file-tree-node-icon"></span><span>layer3.pdf</span></div>
      <div role="treeitem" id="tree-md" data-file-path="D:/docs/guide.md"><span data-testid="file-tree-node-icon"></span><span>guide.md</span></div>
      <div role="treeitem" id="tree-txt" data-file-path="D:/docs/notes.txt"><span data-testid="file-tree-node-icon"></span><span>notes.txt</span></div>
    </section>
    <script src="${hubUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, m) => { if (!ok) throw new Error(m); };
        const openedAux = [];
        const hub = AGContextMenuHub.createContextMenuHub({
          document, window, lang: 'zh-CN', theme: 'light',
          panelRescueButtonPosition: 'sidebar-nav',
          workspaceFileTreeSingleClickNewTab: true,
          onOpenInAuxTab: async (uri) => { openedAux.push(uri); return { ok: true }; },
          onOpenLocalFile: async () => ({ ok: true }),
          onRevealLocalFile: async () => ({ ok: true })
        });
        hub.start();

        // 1. sidebar-nav rescue button MUST match native nav item: 0px border, transparent resting bg, weight <= 500, 16px icon, row wrapper
        const rescueBtn = document.getElementById('ag-panel-rescue-dock-btn');
        assert(rescueBtn, 'rescue button not mounted');
        const refBtn = document.querySelector('[data-testid="plugins-button"]');
        const rCs = getComputedStyle(rescueBtn);
        const refCs = getComputedStyle(refBtn);
        assert(rCs.borderTopWidth === '0px' && rCs.borderRightWidth === '0px' && rCs.borderBottomWidth === '0px' && rCs.borderLeftWidth === '0px', 'rescue btn border must be 0px, got ' + rCs.borderTopWidth);
        assert(rCs.backgroundColor === 'rgba(0, 0, 0, 0)', 'rescue btn resting bg must be transparent, got ' + rCs.backgroundColor);
        assert(Number(rCs.fontWeight) <= 500, 'rescue btn fontWeight must be <= 500, got ' + rCs.fontWeight);
        assert(rCs.boxShadow === 'none', 'rescue btn must have no box-shadow');
        assert(rCs.fontSize === refCs.fontSize, 'fontSize mismatch: ' + rCs.fontSize + ' vs ' + refCs.fontSize);
        assert(rescueBtn.parentElement && rescueBtn.parentElement.getAttribute('data-ag-rescue-row') === 'true', 'must clone native row wrapper');
        assert(rescueBtn.querySelector('.ag-rescue-icon')?.getAttribute('width') === '16', 'icon must match 16px native size');

        // 1b. Switching to dark before host repaints native refBtn (stale dark ink #504945) must NOT lock stale dark ink onto rescue btn
        hub.setTheme('dark');
        assert(!rescueBtn.style.getPropertyValue('--ag-rescue-inactive-color'), 'stale light-mode dark ink must be rejected when switching rescue btn to dark');
        hub.setTheme('light');

        // 2. sidebar-panel-bar position MUST also be borderless & transparent
        hub.setConfig({ panelRescueButtonPosition: 'sidebar-panel-bar' });
        const barBtn = document.getElementById('ag-panel-rescue-dock-btn');
        const barCs = getComputedStyle(barBtn);
        assert(barCs.borderTopWidth === '0px' && barCs.backgroundColor === 'rgba(0, 0, 0, 0)' && Number(barCs.fontWeight) <= 500, 'sidebar-panel-bar rescue btn must be borderless & transparent');

        // 3. Chat link contextmenu: PDF & MD hide ag-cm-open-aux-tab while keeping default/open-with/reveal/copy; HTML shows ag-cm-open-aux-tab
        const openCtx = (el) => {
          const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 });
          el.dispatchEvent(ev);
          return hub.getMenuHost()?.shadowRoot;
        };
        let sr = openCtx(document.getElementById('chat-pdf'));
        assert(sr && !sr.querySelector('[data-testid="ag-cm-open-aux-tab"]'), 'chat PDF contextmenu must hide open-aux-tab');
        assert(sr.querySelector('[data-testid="ag-cm-open-default"]') && sr.querySelector('[data-testid="ag-cm-open-with"]') && sr.querySelector('[data-testid="ag-cm-reveal-file"]') && sr.querySelector('[data-testid="ag-cm-copy-path"]'), 'chat PDF contextmenu must keep default/open-with/reveal/copy');
        hub.closeMenu();

        sr = openCtx(document.getElementById('chat-md'));
        assert(sr && !sr.querySelector('[data-testid="ag-cm-open-aux-tab"]'), 'chat MD contextmenu must hide open-aux-tab');
        hub.closeMenu();

        sr = openCtx(document.getElementById('chat-html'));
        assert(sr && sr.querySelector('[data-testid="ag-cm-open-aux-tab"]'), 'chat HTML contextmenu must show open-aux-tab');
        hub.closeMenu();

        // 4. File tree contextmenu: PDF & MD hide ag-cm-tree-open-aux-tab; TXT shows it
        sr = openCtx(document.getElementById('tree-pdf'));
        assert(sr && !sr.querySelector('[data-testid="ag-cm-tree-open-aux-tab"]'), 'tree PDF contextmenu must hide open-aux-tab');
        assert(sr.querySelector('[data-testid="ag-cm-tree-open-default"]') && sr.querySelector('[data-testid="ag-cm-tree-reveal"]'), 'tree PDF must keep native open/reveal');
        hub.closeMenu();

        sr = openCtx(document.getElementById('tree-txt'));
        assert(sr && sr.querySelector('[data-testid="ag-cm-tree-open-aux-tab"]'), 'tree TXT contextmenu must show open-aux-tab');
        hub.closeMenu();

        // 5. File tree click & dblclick (including Layer 3 relativePath-only row) MUST pass through PDF & MD without preventDefault or onOpenInAuxTab
        for (const id of ['tree-pdf', 'tree-pdf-rel', 'tree-md']) {
          const el = document.getElementById(id);
          const cEv = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
          el.dispatchEvent(cEv);
          assert(!cEv.defaultPrevented, 'click must NOT preventDefault for ' + id);
          const dEv = new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 });
          el.dispatchEvent(dEv);
          assert(!dEv.defaultPrevented, 'dblclick must NOT preventDefault for ' + id);
        }
        assert(openedAux.length === 0, 'PDF/MD clicks must never trigger onOpenInAuxTab');

        // Non-passthrough TXT dblclick opens in aux tab normally
        const dTxt = new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 });
        document.getElementById('tree-txt').dispatchEvent(dTxt);
        assert(dTxt.defaultPrevented && openedAux.length === 1, 'TXT dblclick must still open in aux tab');

        hub.dispose();
        document.body.textContent = 'PASS';
      })().catch(e => { document.body.textContent = 'ERR:' + (e.stack || e); });
    </script>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=2500',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.equal(body, 'PASS');
});

test('Left-sidebar rescue button excludes centered New Chat capsule and keeps compact [6px, 14px] icon-to-label gap in 315px sidebar', (t) => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].find((p) => p && fs.existsSync(p));
  if (!browser) { t.skip('No Chromium/Edge available'); return; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-rescue-gap-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const htmlFile = path.join(tmp, 'rescue-gap.html');
  const hubUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/context-menu-hub.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8">
    <style>
      body {
        margin: 0;
        background: #f9f9f9;
        color: #18181b;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
        --secondary-foreground: #52525b;
        --foreground: #18181b;
        --sidebar-muted: rgba(10, 10, 12, 0.055);
      }
      body[data-host-theme="dark"] {
        background: #18181b;
        color: #f4f4f5;
        --secondary-foreground: #a1a1aa;
        --foreground: #f4f4f5;
        --sidebar-muted: rgba(255, 255, 255, 0.06);
      }
      aside#host-left-sidebar {
        width: 315px;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        border-right: 1px solid #e4e4e7;
      }
      #nav-items {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 6px 8px;
        box-sizing: border-box;
      }
      .nav-row {
        width: 100%;
      }
      .new-chat-capsule {
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 6px;
        width: 100%;
        height: 34px;
        padding: 6px 28px;
        border: 1px solid #d4d4d8;
        border-radius: 999px;
        background: #ffffff;
        color: #18181b;
        font-size: 13px;
        font-weight: 600;
        box-sizing: border-box;
      }
      .native-nav-item {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        text-align: left;
        gap: 8px;
        width: 100%;
        height: 33px;
        padding: 6px 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--secondary-foreground);
        font-size: 13px;
        font-weight: 400;
        line-height: 20px;
        box-sizing: border-box;
      }
      .native-nav-item.is-active {
        background: rgba(10, 10, 12, 0.08);
        color: var(--foreground);
        font-weight: 600;
      }
      #conv-parent {
        display: flex;
        flex-direction: column;
        width: 100%;
        padding: 0;
        box-sizing: border-box;
      }
    </style>
    <aside id="host-left-sidebar">
      <div data-testid="sidebar-navigation-items" id="nav-items">
        <div class="nav-row">
          <button type="button" data-testid="new-conversation-button" class="new-chat-capsule justify-center text-center bg-card border shadow">
            <svg width="16" height="16"></svg><span>+ 新建会话</span>
          </button>
        </div>
        <div class="nav-row">
          <button type="button" data-testid="automations-button" class="native-nav-item">
            <svg width="16" height="16"></svg><span class="truncate">自动化</span>
          </button>
        </div>
        <div class="nav-row">
          <button type="button" data-testid="plugins-button" aria-current="page" class="native-nav-item is-active">
            <svg width="16" height="16"></svg><span class="truncate">插件</span>
          </button>
        </div>
      </div>
      <div id="conv-parent">
        <div data-testid="conversation-list-sidebar">
          <div data-testid="conversation-row-sidebar"><span>会话 A</span></div>
        </div>
      </div>
    </aside>
    <script src="${hubUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, m) => { if (!ok) throw new Error(m); };
        const refNavBtn = document.querySelector('[data-testid="automations-button"]');
        const refNavSvg = refNavBtn.querySelector('svg');

        const hub = AGContextMenuHub.createContextMenuHub({
          document,
          window,
          lang: 'zh-CN',
          theme: 'light',
          panelRescueButtonPosition: 'sidebar-panel-bar'
        });
        hub.start();

        const verifyLeftCompactGeometry = (modeLabel) => {
          const btn = document.getElementById('ag-panel-rescue-dock-btn');
          assert(btn, modeLabel + ': rescue button missing');
          const iconWrap = btn.querySelector('.ag-rescue-icon-wrap');
          const iconSvg = btn.querySelector('.ag-rescue-icon');
          const lbl = btn.querySelector('.ag-rescue-lbl');
          assert(iconWrap && iconSvg && lbl, modeLabel + ': rescue inner nodes missing');

          const btnCs = getComputedStyle(btn);
          const lblCs = getComputedStyle(lbl);
          const refCs = getComputedStyle(refNavBtn);

          assert(btnCs.display === 'flex', modeLabel + ': display must be flex, got ' + btnCs.display);
          assert(
            (btnCs.justifyContent === 'flex-start' || btnCs.justifyContent === 'flow-start') && btnCs.justifyContent === refCs.justifyContent,
            modeLabel + ': justifyContent must be flex-start/flow-start matching native nav item, got ' + btnCs.justifyContent
          );
          assert(btnCs.textAlign === 'left', modeLabel + ': button textAlign must be left, got ' + btnCs.textAlign);
          assert(lblCs.textAlign === 'left', modeLabel + ': label textAlign must be left, got ' + lblCs.textAlign);
          assert(lblCs.flexGrow === '0', modeLabel + ': label flexGrow must be 0, got ' + lblCs.flexGrow);
          assert(btnCs.borderRadius === refCs.borderRadius, modeLabel + ': borderRadius must match native nav item (' + refCs.borderRadius + '), got ' + btnCs.borderRadius);
          assert(btnCs.fontSize === refCs.fontSize, modeLabel + ': fontSize must match native nav item, got ' + btnCs.fontSize);
          assert(Number(btnCs.fontWeight) <= 500, modeLabel + ': fontWeight must not inherit 600 capsule weight, got ' + btnCs.fontWeight);
          assert(btnCs.borderTopWidth === '0px', modeLabel + ': border must be 0px');

          const btnRect = btn.getBoundingClientRect();
          const iconRect = iconWrap.getBoundingClientRect();
          const svgRect = iconSvg.getBoundingClientRect();
          const lblRect = lbl.getBoundingClientRect();
          const refSvgRect = refNavSvg.getBoundingClientRect();

          assert(btnRect.width >= 280 && btnRect.width <= 315, modeLabel + ': button width unexpected: ' + btnRect.width);
          const iconToLabelGap = lblRect.left - iconRect.right;
          assert(
            iconToLabelGap >= 6 && iconToLabelGap <= 14,
            modeLabel + ': icon-to-label gap must fall in [6, 14]px, got ' + iconToLabelGap
          );
          assert(
            lblRect.width < btnRect.width * 0.55,
            modeLabel + ': label must stay compact and not stretch across 315px sidebar, got width ' + lblRect.width + ' of ' + btnRect.width
          );
          assert(
            Math.abs(svgRect.left - refSvgRect.left) <= 1.5,
            modeLabel + ': rescue icon X (' + svgRect.left + ') must align with native nav icon X (' + refSvgRect.left + ')'
          );
        };

        // 1. Conversation sidebar mode ("左侧会话栏" / sidebar-panel-bar) in light theme
        verifyLeftCompactGeometry('sidebar-panel-bar/light');
        const lightBtn = document.getElementById('ag-panel-rescue-dock-btn');
        assert(
          getComputedStyle(lightBtn).color === getComputedStyle(refNavBtn).color,
          'light color must match native unselected nav item'
        );

        // 2. Dark theme parity in conversation sidebar mode
        document.body.setAttribute('data-host-theme', 'dark');
        hub.setTheme('dark');
        verifyLeftCompactGeometry('sidebar-panel-bar/dark');
        assert(
          getComputedStyle(lightBtn).color === getComputedStyle(refNavBtn).color,
          'dark color must match native unselected nav item'
        );

        // 3. Main sidebar navigation mode ("左侧主导航" / sidebar-nav), even if only New Chat is unselected (light & dark)
        document.body.removeAttribute('data-host-theme');
        hub.setTheme('light');
        refNavBtn.classList.add('is-active');
        refNavBtn.setAttribute('aria-current', 'page');
        hub.setConfig({ panelRescueButtonPosition: 'sidebar-nav' });
        verifyLeftCompactGeometry('sidebar-nav/light/all-ordinary-active');

        document.body.setAttribute('data-host-theme', 'dark');
        hub.setTheme('dark');
        verifyLeftCompactGeometry('sidebar-nav/dark/all-ordinary-active');

        hub.dispose();
        document.body.textContent = 'PASS';
      })().catch((e) => { document.body.textContent = 'ERR:' + (e.stack || e); });
    </script>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=2500',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.equal(body, 'PASS');
});
