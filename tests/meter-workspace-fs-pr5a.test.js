'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const wsFs = require('../lib/meter-workspace-fs');
const ctxHub = require('../src/renderer/context-menu-hub');

test('G6 PR5A: workspace root fence allows ancestor NTFS Junction above root, blocks interior symlink escape, UNC, ADS, and .. traversal', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5a-sec-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const realContainer = path.join(base, 'real-storage');
  const realWs = path.join(realContainer, 'my-project');
  const outsideDir = path.join(base, 'secret-outside');
  fs.mkdirSync(realWs, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'top-secret', 'utf8');
  fs.writeFileSync(path.join(realWs, 'hello.txt'), 'world', 'utf8');

  // Ancestor NTFS Junction ABOVE workspaceRoot (like ~/.gemini/antigravity -> D:\...)
  const junctionContainer = path.join(base, 'junction-storage');
  fs.symlinkSync(realContainer, junctionContainer, process.platform === 'win32' ? 'junction' : 'dir');
  const wsViaJunction = path.join(junctionContainer, 'my-project');

  // Allowed: file inside workspace accessed through ancestor Junction
  const okRes = wsFs.resolvePathInWorkspace(path.join(wsViaJunction, 'hello.txt'), {
    workspaceRoots: [wsViaJunction],
    useCollectorRoots: false
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.relativePath, 'hello.txt');

  // Blocked: interior symlink/junction inside workspace pointing outside
  const evilLink = path.join(realWs, 'evil-escape');
  fs.symlinkSync(outsideDir, evilLink, process.platform === 'win32' ? 'junction' : 'dir');
  const escRes = wsFs.resolvePathInWorkspace(path.join(evilLink, 'secret.txt'), {
    workspaceRoots: [wsViaJunction],
    useCollectorRoots: false
  });
  assert.equal(escRes.ok, false);
  assert.equal(escRes.errorCode, 'symlink_escape');

  // Blocked: UNC, .. traversal, outside workspace, ADS
  assert.equal(wsFs.resolvePathInWorkspace('\\\\evil-host\\share\\a.txt', { workspaceRoots: [realWs], useCollectorRoots: false }).errorCode, 'unc_blocked');
  assert.equal(wsFs.resolvePathInWorkspace(path.join(realWs, '..', '..', 'secret-outside', 'secret.txt'), { workspaceRoots: [realWs], useCollectorRoots: false }).errorCode, 'outside_workspace');
  if (process.platform === 'win32') {
    assert.equal(wsFs.resolvePathInWorkspace(path.join(realWs, 'hello.txt:stream'), { workspaceRoots: [realWs], useCollectorRoots: false }).ok, false);
  }
});

test('G6 PR5A: CRUD, rename, copy/move non-collision, self-nesting block, .git/root protection, and trash-only (NEVER fs.rmSync)', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5a-ops-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const ws = path.join(base, 'repo');
  const gitDir = path.join(ws, '.git');
  fs.mkdirSync(gitDir, { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
  const opts = { workspaceRoots: [ws], useCollectorRoots: false };

  // 1. Create file & folder + reject reserved/illegal names
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'createFile', parentDir: ws, name: 'CON.txt' }, opts)).errorCode, 'reserved_name');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'createFile', parentDir: ws, name: 'bad:name.txt' }, opts)).errorCode, 'invalid_name');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'createFolder', parentDir: ws, name: '.git' }, opts)).errorCode, 'protected_path');

  const cFolder = await wsFs.handleWorkspaceFsAction({ action: 'createFolder', parentDir: ws, name: 'docs' }, opts);
  assert.equal(cFolder.ok, true);
  const cFile = await wsFs.handleWorkspaceFsAction({ action: 'createFile', parentDir: cFolder.realPath, name: 'note.md' }, opts);
  assert.equal(cFile.ok, true);
  // Duplicate create rejected
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'createFile', parentDir: cFolder.realPath, name: 'note.md' }, opts)).errorCode, 'already_exists');

  // 2. Rename + protect workspaceRoot & .git
  const renamed = await wsFs.handleWorkspaceFsAction({ action: 'rename', path: cFile.realPath, newName: 'guide.md' }, opts);
  assert.equal(renamed.ok, true);
  assert.equal(path.basename(renamed.realPath), 'guide.md');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'rename', path: ws, newName: 'hacked' }, opts)).errorCode, 'protected_path');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'rename', path: gitDir, newName: 'not-git' }, opts)).errorCode, 'protected_path');

  // 3. Copy with non-colliding suffix & self-nesting block
  const copied = await wsFs.handleWorkspaceFsAction({ action: 'copy', paths: [renamed.realPath], destDir: cFolder.realPath }, opts);
  assert.equal(copied.ok, true);
  assert.equal(copied.items[0].name, 'guide (1).md');

  const subDir = path.join(cFolder.realPath, 'sub');
  fs.mkdirSync(subDir, { recursive: true });
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'copy', paths: [cFolder.realPath], destDir: subDir }, opts)).errorCode, 'self_nesting_blocked');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'move', paths: [cFolder.realPath], destDir: cFolder.realPath }, opts)).errorCode, 'self_nesting_blocked');

  // 4. Trash MUST refuse without shell.trashItem and NEVER hard-delete files!
  const noTrash = await wsFs.handleWorkspaceFsAction({ action: 'trash', path: renamed.realPath, confirmed: true }, opts);
  assert.equal(noTrash.ok, false);
  assert.equal(noTrash.errorCode, 'trash_unavailable');
  assert.equal(fs.existsSync(renamed.realPath), true, 'file MUST still exist when trash is unavailable');

  // Non-empty directory requires explicit confirm
  const needConfirm = await wsFs.handleWorkspaceFsAction({ action: 'trash', path: cFolder.realPath }, { ...opts, trashItem: async () => {} });
  assert.equal(needConfirm.ok, false);
  assert.equal(needConfirm.errorCode, 'confirm_non_empty_dir');
  assert.equal(needConfirm.needsConfirm, true);

  // Protect root and .git from trash even with trashItem available
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'trash', path: ws, confirmed: true }, { ...opts, trashItem: async () => {} })).errorCode, 'protected_path');
  assert.equal((await wsFs.handleWorkspaceFsAction({ action: 'trash', path: gitDir, confirmed: true }, { ...opts, trashItem: async () => {} })).errorCode, 'protected_path');

  // Trash invokes injected electronShell.trashItem
  const trashed = [];
  const okTrash = await wsFs.handleWorkspaceFsAction(
    { action: 'trash', path: renamed.realPath, confirmed: true },
    { ...opts, electronShell: { trashItem: async (p) => { trashed.push(p); } } }
  );
  assert.equal(okTrash.ok, true);
  assert.equal(trashed.length, 1);
});

test('G6 PR1+PR5A: Fiber 3-layer workspace tree extraction (3-way file/dir/blank) & panelRescueButtonPosition strictly allows only off/sidebar-nav/sidebar-panel-bar', () => {
  // Position normalization allows only 3 valid positions (legacy 4 chat corners & floating orb map to off)
  assert.equal(ctxHub.normalizePanelRescuePosition('off'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('sidebar-nav'), 'sidebar-nav');
  assert.equal(ctxHub.normalizePanelRescuePosition('sidebar-panel-bar'), 'sidebar-panel-bar');
  assert.equal(ctxHub.normalizePanelRescuePosition('chat-top-right'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('chat-top-left'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('chat-bottom-right'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('chat-bottom-left'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('floating-orb'), 'off');
  assert.equal(ctxHub.normalizePanelRescuePosition('orb'), 'off');

  // Simulate Antigravity 2.42.0 FileTreeNode with React Fiber on [data-testid="file-tree-node-icon"]
  const fakeIcon = {
    nodeType: 1,
    getAttribute: (k) => (k === 'data-testid' ? 'file-tree-node-icon' : null),
    hasAttribute: () => false,
    __reactFiber$: {
      memoizedProps: { uri: 'file:///D:/repo/report.html', isDirectory: false },
      return: { memoizedProps: { rootUris: ['file:///D:/repo'] } }
    }
  };
  const fakeRow = {
    nodeType: 1,
    getAttribute: () => null,
    hasAttribute: () => false,
    querySelector: (sel) => (sel === '[data-testid="file-tree-node-icon"]' ? fakeIcon : null)
  };
  const fakeSidebar = {
    nodeType: 1,
    getAttribute: (k) => (k === 'data-testid' ? 'tab-file-tree-sidebar' : null),
    hasAttribute: () => false
  };
  fakeIcon.parentElement = fakeRow;
  fakeRow.parentElement = fakeSidebar;
  fakeIcon.closest = (sel) => (sel.includes('file-tree-node-icon') ? fakeIcon : (sel.includes('tab-file-tree-sidebar') ? fakeSidebar : null));
  fakeRow.closest = (sel) => (sel.includes('tab-file-tree-sidebar') ? fakeSidebar : null);

  const hit = ctxHub.extractWorkspaceTreeNodeFromEvent(fakeIcon, [fakeIcon, fakeRow, fakeSidebar]);
  assert.ok(hit);
  assert.equal(hit.source, 'react-fiber');
  assert.equal(hit.rawUri, 'file:///D:/repo/report.html');
  assert.equal(hit.isDirectory, false);
  assert.equal(hit.workspaceRoots.length, 1);
});

test('G6+G7 backend: readWorkspaceFile binary sniff & writeWorkspaceFile expectedMtimeMs optimistic lock', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5b-io-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const ws = path.join(base, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const mdFile = path.join(ws, 'doc.md');
  const binFile = path.join(ws, 'bin.dat');
  fs.writeFileSync(mdFile, '# v1\n', 'utf8');
  fs.writeFileSync(binFile, Buffer.from([0x89, 0x50, 0x00, 0x47, 0x0d]));
  const opts = { workspaceRoots: [ws], useCollectorRoots: false };

  const rBin = wsFs.readWorkspaceFile({ path: binFile }, opts);
  assert.equal(rBin.ok, true);
  assert.equal(rBin.isBinary, true);
  assert.equal(rBin.editable, false);

  const r1 = wsFs.readWorkspaceFile({ path: mdFile }, opts);
  assert.equal(r1.ok, true);
  assert.equal(r1.content, '# v1\n');
  assert.equal(r1.editable, true);

  // Optimistic lock succeeds with matching mtimeMs
  const w1 = wsFs.writeWorkspaceFile({ path: mdFile, content: '# v2\n', expectedMtimeMs: r1.mtimeMs }, opts);
  assert.equal(w1.ok, true);

  // Simulate external AI edit shifting mtimeMs
  const bumped = new Date(Date.now() + 5000);
  fs.utimesSync(mdFile, bumped, bumped);

  // Stale expectedMtimeMs MUST return conflict_mtime and NOT overwrite!
  const wConflict = wsFs.writeWorkspaceFile({ path: mdFile, content: '# stale\n', expectedMtimeMs: w1.mtimeMs }, opts);
  assert.equal(wConflict.ok, false);
  assert.equal(wConflict.errorCode, 'conflict_mtime');
  assert.equal(fs.readFileSync(mdFile, 'utf8'), '# v2\n');

  // Reject > 1 MiB write
  const huge = 'a'.repeat(wsFs.MAX_EDIT_FILE_BYTES + 16);
  assert.equal(wsFs.writeWorkspaceFile({ path: mdFile, content: huge, forceOverwrite: true }, opts).errorCode, 'file_too_large');
});

test('G6+G7 security regression: missing expectedMtimeMs blocked, alias+interior symlink escape blocked, sub/.git move/copy blocked, failed copy rollback, and # HTML probe', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5a-adv-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const realWs = path.join(base, 'real-ws');
  const outside = path.join(base, 'outside');
  const aliasWs = path.join(base, 'alias-ws');
  fs.mkdirSync(path.join(realWs, 'sub', '.git'), { recursive: true });
  fs.mkdirSync(path.join(realWs, 'dir-with-link'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret', 'utf8');
  fs.writeFileSync(path.join(realWs, 'doc.md'), 'original', 'utf8');
  fs.writeFileSync(path.join(realWs, 'sub', '.git', 'HEAD'), 'fake', 'utf8');
  fs.writeFileSync(path.join(realWs, 'dir-with-link', 'ok.txt'), 'ok', 'utf8');
  fs.symlinkSync(realWs, aliasWs, process.platform === 'win32' ? 'junction' : 'dir');
  fs.symlinkSync(outside, path.join(realWs, 'inner-link'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.symlinkSync(outside, path.join(realWs, 'dir-with-link', 'bad-link'), process.platform === 'win32' ? 'junction' : 'dir');

  const opts = { workspaceRoots: [realWs], useCollectorRoots: false };

  // 1. Omitting expectedMtimeMs MUST NOT silently overwrite
  const noMtime = wsFs.writeWorkspaceFile({ path: path.join(realWs, 'doc.md'), content: 'bypassed' }, opts);
  assert.equal(noMtime.ok, false);
  assert.equal(noMtime.errorCode, 'missing_expected_mtime');
  assert.equal(fs.readFileSync(path.join(realWs, 'doc.md'), 'utf8'), 'original');

  // 2. Unregistered ancestor alias + interior symlink MUST still return symlink_escape
  const aliasInterior = wsFs.resolvePathInWorkspace(path.join(aliasWs, 'inner-link', 'secret.txt'), opts);
  assert.equal(aliasInterior.ok, false);
  assert.equal(aliasInterior.errorCode, 'symlink_escape');

  // 3. Moving or copying a nested `.git` into workspace root MUST be blocked as protected_path
  const moveGit = await wsFs.handleWorkspaceFsAction({ action: 'move', paths: [path.join(realWs, 'sub', '.git')], destDir: realWs }, opts);
  assert.equal(moveGit.ok, false);
  assert.equal(moveGit.errorCode, 'protected_path');
  const copyGit = await wsFs.handleWorkspaceFsAction({ action: 'copy', paths: [path.join(realWs, 'sub', '.git')], destDir: realWs }, opts);
  assert.equal(copyGit.ok, false);
  assert.equal(copyGit.errorCode, 'protected_path');

  // 4. Failed recursive copy (hitting interior symlink) rolls back newly created partial directory
  const copyDest = path.join(realWs, 'dest');
  fs.mkdirSync(copyDest, { recursive: true });
  const failCopy = await wsFs.handleWorkspaceFsAction({ action: 'copy', paths: [path.join(realWs, 'dir-with-link')], destDir: copyDest }, opts);
  assert.equal(failCopy.ok, false);
  assert.equal(failCopy.errorCode, 'symlink_escape');
  assert.equal(fs.existsSync(path.join(copyDest, 'dir-with-link')), false, 'partial copy dir must be rolled back');

  // 5. Large minified HTML with `#` in filename MUST still trigger htmlRisk.risky=true
  const hashHtml = path.join(realWs, 'report#1.html');
  fs.writeFileSync(hashHtml, '<div>' + 'x'.repeat(25000) + '</div>', 'utf8');
  const rHtml = wsFs.readWorkspaceFile({ path: hashHtml }, opts);
  assert.equal(rHtml.ok, true);
  assert.equal(rHtml.htmlRisk?.ok, true);
  assert.equal(rHtml.htmlRisk?.risky, true);
});

test('PR1 regression: sidebar rescue dock removes legacy 4 chat corners (normalizes to off) and mounts cleanly in sidebar-nav', () => {
  const hubMod = require('../src/renderer/context-menu-hub');
  const makeEl = (tag, id, rect) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: id || '',
      style: { cssText: '', position: 'static' },
      children: [],
      parentElement: null,
      innerHTML: '',
      title: '',
      textContent: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => rect || { top: 0, left: 0, right: 900, bottom: 700, width: 900, height: 700 },
      appendChild(child) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        child.parentElement = this;
        this.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(c => c !== child);
        child.parentElement = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.unshift(child);
        return child;
      },
      remove() {
        if (this.parentElement) {
          this.parentElement.children = this.parentElement.children.filter(c => c !== this);
          this.parentElement = null;
        }
      },
      querySelector(sel) {
        if (sel === '.ag-rescue-lbl') {
          if (!this._lbl) this._lbl = { textContent: '' };
          return this._lbl;
        }
        return null;
      },
      contains(node) { return node === this || this.children.includes(node); },
      get firstChild() { return this.children[0] || null; }
    };
    return el;
  };

  const navBox = makeEl('div', 'nav');
  const sbWrap = makeEl('div', 'sb-wrap');
  const sbList = makeEl('div', 'sb-list');
  sbWrap.appendChild(sbList);
  const chatView = makeEl('div', 'chat-view', { top: 0, left: 260, right: 1200, bottom: 800, width: 940, height: 800 });
  const topTabsPill = makeEl('div', 'ag-session-tabs-host', { top: 44, left: 274, right: 780, bottom: 84, width: 506, height: 40 });
  const composerEl = makeEl('div', 'composer', { top: 680, left: 280, right: 1180, bottom: 788, width: 900, height: 108 });
  chatView.appendChild(composerEl);

  let createdBtn = null;
  const doc = {
    body: makeEl('body', 'body'),
    documentElement: makeEl('html', 'html'),
    addEventListener() {},
    removeEventListener() {},
    createElement(tag) {
      const el = makeEl(tag, '');
      if (tag === 'button') createdBtn = el;
      return el;
    },
    getElementById(id) {
      if (id === 'ag-session-tabs-host') return topTabsPill;
      if (id === 'ag-panel-rescue-dock-btn') return createdBtn && createdBtn.parentElement ? createdBtn : null;
      return null;
    },
    querySelector(sel) {
      if (sel === '[data-testid="sidebar-navigation-items"]') return navBox;
      if (sel === '[data-testid="conversation-list-sidebar"]') return sbList;
      if (sel === '[data-testid="conversation-view"]') return chatView;
      if (sel === '.surface-composer') return composerEl;
      return null;
    },
    querySelectorAll() { return []; }
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: (el) => ({ position: el?.style?.position || 'static' })
  };

  const ctrl = hubMod.createContextMenuHub({
    document: doc,
    window: win,
    panelRescueButtonPosition: 'chat-bottom-right'
  });
  ctrl.start();

  // Legacy 4 chat corners are removed and must normalize to 'off' (no button mounted)
  assert.equal(doc.getElementById('ag-panel-rescue-dock-btn'), null);

  for (const legacyPos of ['chat-bottom-left', 'chat-top-left', 'chat-top-right']) {
    ctrl.setConfig({ panelRescueButtonPosition: legacyPos });
    assert.equal(doc.getElementById('ag-panel-rescue-dock-btn'), null, `legacy ${legacyPos} must normalize to off`);
  }

  // Switching to sidebar-nav mounts cleanly inside navBox with static positioning
  ctrl.setConfig({ panelRescueButtonPosition: 'sidebar-nav' });
  const navBtn = doc.getElementById('ag-panel-rescue-dock-btn');
  assert.ok(navBtn && navBtn.parentElement === navBox);
  assert.equal(navBtn.getAttribute('data-ag-rescue-pos'), 'sidebar-nav');
  assert.match(navBtn.style.cssText, /position:static;/);

  ctrl.setConfig({ panelRescueButtonPosition: 'off' });
  assert.equal(doc.getElementById('ag-panel-rescue-dock-btn'), null);
  ctrl.dispose();
});

test('Wave 2: revealLocalFileInManager uses electronShell for both file and directory, live-host & ide-bridge expose workspaceFs capabilities', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w2-shell-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const subDir = path.join(base, 'sub dir %100');
  fs.mkdirSync(subDir, { recursive: true });
  const filePath = path.join(subDir, 'demo.txt');
  fs.writeFileSync(filePath, 'ok', 'utf8');

  const { revealLocalFileInManager } = require('../lib/meter-file-reveal');
  const shown = [];
  const opened = [];
  let spawnCalled = false;
  const fakeShell = {
    showItemInFolder: (p) => { shown.push(p); },
    openPath: async (p) => { opened.push(p); return ''; }
  };
  const spawnGuard = () => { spawnCalled = true; throw new Error('spawn must not be called when electronShell is present'); };

  const rFile = await revealLocalFileInManager(filePath, { electronShell: fakeShell, spawnImpl: spawnGuard, literalPath: true });
  assert.equal(rFile.ok, true);
  assert.equal(rFile.method, 'electron-shell');
  assert.equal(shown.length, 1);
  assert.equal(spawnCalled, false);

  const rDir = await revealLocalFileInManager(subDir, { electronShell: fakeShell, spawnImpl: spawnGuard, literalPath: true });
  assert.equal(rDir.ok, true);
  assert.equal(rDir.method, 'electron-shell');
  assert.equal(opened.length, 1);
  assert.equal(spawnCalled, false);

  // Verify LIVE_CAPABILITIES & IDE_BRIDGE_CAPABILITIES include workspaceFs / readWorkspaceFile / writeWorkspaceFile
  const { LIVE_CAPABILITIES } = require('../lib/live-host');
  const { IDE_BRIDGE_CAPABILITIES } = require('../lib/ide-bridge');
  for (const cap of ['workspaceFs', 'readWorkspaceFile', 'writeWorkspaceFile']) {
    assert.equal(LIVE_CAPABILITIES[cap], true, `LIVE_CAPABILITIES.${cap} must be true`);
    assert.equal(IDE_BRIDGE_CAPABILITIES[cap], true, `IDE_BRIDGE_CAPABILITIES.${cap} must be true`);
  }
});

test('Review regression: blank scroll container in multi-row file tree resolves to kind=blank (never first row)', async () => {
  const hubMod = require('../src/renderer/context-menu-hub');
  const makeNode = (tag, attrs = {}, children = []) => {
    const map = new Map(Object.entries(attrs));
    const node = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      parentElement: null,
      children: [],
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      hasAttribute: (k) => map.has(k),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: (k) => map.delete(k),
      closest(sel) {
        let cur = this;
        const parts = sel.split(',').map(s => s.trim());
        while (cur) {
          for (const p of parts) {
            if (p === '[role="treeitem"]' && cur.getAttribute('role') === 'treeitem') return cur;
            if (p === '[data-testid="tab-file-tree-sidebar"]' && cur.getAttribute('data-testid') === 'tab-file-tree-sidebar') return cur;
            if (p === '[data-testid="file-tree-node-icon"]' && cur.getAttribute('data-testid') === 'file-tree-node-icon') return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const c of el.children) {
            if ((sel === '[role="treeitem"]' && c.getAttribute('role') === 'treeitem')
              || (sel === '[data-testid="file-tree-node-icon"]' && c.getAttribute('data-testid') === 'file-tree-node-icon')) {
              out.push(c);
            }
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    for (const c of children) {
      c.parentElement = node;
      node.children.push(c);
    }
    return node;
  };

  const icon1 = makeNode('span', { 'data-testid': 'file-tree-node-icon' });
  const row1 = makeNode('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\alpha.ts' }, [icon1]);
  const icon2 = makeNode('span', { 'data-testid': 'file-tree-node-icon' });
  const row2 = makeNode('div', { role: 'treeitem', 'data-file-path': 'D:\\ws\\beta.ts' }, [icon2]);
  const scrollList = makeNode('div', { class: 'file-tree-scroll-list' }, [row1, row2]);
  const sidebar = makeNode('div', { 'data-testid': 'tab-file-tree-sidebar', 'data-workspace-root': 'D:\\ws' }, [scrollList]);

  const blankHit = hubMod.extractWorkspaceTreeNodeFromEvent(scrollList, [scrollList, sidebar]);
  assert.ok(blankHit);
  assert.equal(blankHit.kind, 'blank');
  assert.equal(blankHit.isBlank, true);
  assert.equal(blankHit.rawUri, 'D:\\ws');

  const fileHit = hubMod.extractWorkspaceTreeNodeFromEvent(icon2, [icon2, row2, scrollList, sidebar]);
  assert.ok(fileHit);
  assert.equal(fileHit.kind, 'file');
  assert.equal(fileHit.rawUri, 'D:\\ws\\beta.ts');
});

test('Review regression: unsafe system/drive workspaceRoot blocked, UTF-8 boundary truncation clean, batch pre-validation atomic, and MAIN_CAPABILITIES complete', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5a-boost-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const ws = path.join(base, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const opts = { workspaceRoots: [ws], useCollectorRoots: false };

  // 1. Unsafe system / filesystem root / home dir MUST be rejected as workspaceRoot
  const fsRoot = path.parse(base).root;
  assert.equal(wsFs.collectRegisteredWorkspaceRoots({ workspaceRoots: [fsRoot, os.homedir()], useCollectorRoots: false }).length, 0);
  if (process.platform === 'win32' && process.env.SystemRoot) {
    assert.equal(wsFs.collectRegisteredWorkspaceRoots({ workspaceRoots: [process.env.SystemRoot], useCollectorRoots: false }).length, 0);
  }

  // 2. Truncated >1MiB UTF-8 file with multi-byte Chinese characters crossing the 1 MiB boundary must NOT emit U+FFFD
  const bigUtf8 = path.join(ws, 'big-cjk.txt');
  const pad = Buffer.alloc(wsFs.MAX_EDIT_FILE_BYTES - 1, 0x61);
  const cjk = Buffer.from('测试UTF8截断边界', 'utf8');
  fs.writeFileSync(bigUtf8, Buffer.concat([pad, cjk]));
  const readBig = wsFs.readWorkspaceFile({ path: bigUtf8 }, opts);
  assert.equal(readBig.ok, true);
  assert.equal(readBig.truncated, true);
  assert.equal(readBig.content.includes('\uFFFD'), false, 'truncated UTF-8 content must not contain U+FFFD replacement char');
  assert.equal(readBig.content.length, wsFs.MAX_EDIT_FILE_BYTES - 1);

  // 3. Batch move pre-validates ALL sources before mutating any file on disk
  const aFile = path.join(ws, 'a.txt');
  const dstDir = path.join(ws, 'dst');
  fs.mkdirSync(dstDir, { recursive: true });
  fs.writeFileSync(aFile, 'alpha', 'utf8');
  const badBatchMove = await wsFs.handleWorkspaceFsAction(
    { action: 'move', paths: [aFile, path.join(ws, 'missing.txt')], destDir: dstDir },
    opts
  );
  assert.equal(badBatchMove.ok, false);
  assert.equal(fs.existsSync(aFile), true, 'a.txt must NOT be moved when second batch item fails validation');
  assert.equal(fs.existsSync(path.join(dstDir, 'a.txt')), false);

  // 4. MAIN_CAPABILITIES exposes all PR B capabilities
  const { MAIN_CAPABILITIES } = require('../lib/meter-main');
  for (const cap of ['openLocalFile', 'openContextItem', 'workspaceFs', 'readWorkspaceFile', 'writeWorkspaceFile']) {
    assert.equal(MAIN_CAPABILITIES[cap], true, `MAIN_CAPABILITIES.${cap} must be true`);
  }
});

test('Review regression 2: EXDEV file/dir move, EXDEV EEXIST never deletes pre-existing target, and batch parent+child move deduplicates cleanly', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5a-exdev-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const ws = path.join(base, 'ws');
  const dstDir = path.join(ws, 'dst');
  fs.mkdirSync(dstDir, { recursive: true });

  // 1. Mocked EXDEV single-file move succeeds via verified copy + unlink
  const exFile = path.join(ws, 'cross.txt');
  fs.writeFileSync(exFile, 'cross-drive-payload', 'utf8');
  const exdevFs = Object.assign(Object.create(fs), {
    renameSync() {
      const err = new Error('EXDEV: cross-device link not permitted');
      err.code = 'EXDEV';
      throw err;
    }
  });
  const okExdev = await wsFs.handleWorkspaceFsAction(
    { action: 'move', paths: [exFile], destDir: dstDir },
    { workspaceRoots: [ws], useCollectorRoots: false, fsImpl: exdevFs }
  );
  assert.equal(okExdev.ok, true);
  assert.equal(fs.existsSync(exFile), false);
  assert.equal(fs.readFileSync(path.join(dstDir, 'cross.txt'), 'utf8'), 'cross-drive-payload');

  // 2. Mocked EXDEV directory move returns cross_device_unsupported without deleting source
  const exSubDir = path.join(ws, 'sub-dir');
  fs.mkdirSync(exSubDir, { recursive: true });
  fs.writeFileSync(path.join(exSubDir, 'keep.txt'), 'keep', 'utf8');
  const dirExdev = await wsFs.handleWorkspaceFsAction(
    { action: 'move', paths: [exSubDir], destDir: dstDir },
    { workspaceRoots: [ws], useCollectorRoots: false, fsImpl: exdevFs }
  );
  assert.equal(dirExdev.ok, false);
  assert.equal(dirExdev.errorCode, 'cross_device_unsupported');
  assert.equal(fs.existsSync(path.join(exSubDir, 'keep.txt')), true);

  // 3. EXDEV + concurrent EEXIST on copyFileSync MUST NOT unlink the pre-existing target file
  const raceSrc = path.join(ws, 'race.txt');
  const raceDst = path.join(dstDir, 'race.txt');
  fs.writeFileSync(raceSrc, 'from-src', 'utf8');
  let unlinkedPaths = [];
  const raceExdevFs = Object.assign(Object.create(fs), {
    renameSync() {
      // Simulate another writer creating raceDst right before copyFileSync runs
      fs.writeFileSync(raceDst, 'pre-existing-precious-data', 'utf8');
      const err = new Error('EXDEV');
      err.code = 'EXDEV';
      throw err;
    },
    unlinkSync(p) {
      unlinkedPaths.push(p);
      return fs.unlinkSync(p);
    }
  });
  const raceRes = await wsFs.handleWorkspaceFsAction(
    { action: 'move', paths: [raceSrc], destDir: dstDir },
    { workspaceRoots: [ws], useCollectorRoots: false, fsImpl: raceExdevFs }
  );
  assert.equal(raceRes.ok, false);
  assert.equal(raceRes.errorCode, 'already_exists');
  assert.equal(fs.readFileSync(raceDst, 'utf8'), 'pre-existing-precious-data', 'pre-existing target must never be deleted on EEXIST');
  assert.equal(fs.readFileSync(raceSrc, 'utf8'), 'from-src', 'source must remain intact');
  assert.equal(unlinkedPaths.length, 0);

  // 4. Batch move containing both a parent directory and its own child file succeeds cleanly without ENOENT
  const batchParent = path.join(ws, 'parent-batch');
  const batchChild = path.join(batchParent, 'nested.txt');
  fs.mkdirSync(batchParent, { recursive: true });
  fs.writeFileSync(batchChild, 'nested-content', 'utf8');
  const batchRes = await wsFs.handleWorkspaceFsAction(
    { action: 'move', paths: [batchParent, batchChild], destDir: dstDir },
    { workspaceRoots: [ws], useCollectorRoots: false }
  );
  assert.equal(batchRes.ok, true);
  assert.equal(fs.readFileSync(path.join(dstDir, 'parent-batch', 'nested.txt'), 'utf8'), 'nested-content');
});
