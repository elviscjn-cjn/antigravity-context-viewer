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
