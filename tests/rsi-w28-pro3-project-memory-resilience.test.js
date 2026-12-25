'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { manageProjectMemory } = require('../lib/meter-storage');

function expectedNoteId(text) {
  return crypto.createHash('sha256').update(String(text).normalize('NFC')).digest('hex').slice(0, 24);
}

function createTempProject(t, prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `acv-w28-pro3-${prefix}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('R28-05A: 末尾附加用户自定义非托管 Markdown 时 read/add/edit/delete/toggle 全部正常并无损保留尾块', t => {
  const root = createTempProject(t, 'tail-preserve');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  assert.equal(manageProjectMemory(root, { action: 'toggle', enabled: true }).ok, true);
  const firstAdd = manageProjectMemory(root, { action: 'add', text: '项目代码统一使用双空格缩进。' });
  assert.equal(firstAdd.ok, true);
  assert.equal(firstAdd.notes.length, 1);

  const customTail = [
    '',
    '## 团队手工维护说明',
    '以下是人工补充的长期背景，不得被自动清理：',
    '',
    '- 发布前请先核对构建产物清单。',
    '- 涉及数据库变更时附带回滚脚本。',
    '',
    '```sh',
    'node cli.js status',
    '```',
    ''
  ].join('\n');

  fs.appendFileSync(ruleFile, customTail, 'utf8');

  const readRes = manageProjectMemory(root, { action: 'read' });
  assert.equal(readRes.ok, true);
  assert.equal(readRes.enabled, true);
  assert.equal(readRes.notes.length, 1);
  assert.equal(readRes.notes[0].text, '项目代码统一使用双空格缩进。');

  const addRes = manageProjectMemory(root, { action: 'add', text: '所有日期统一输出 ISO 8601 格式。' });
  assert.equal(addRes.ok, true);
  assert.equal(addRes.notes.length, 2);
  assert.ok(fs.readFileSync(ruleFile, 'utf8').endsWith(customTail));

  const targetNote = addRes.notes[0];
  const editRes = manageProjectMemory(root, {
    action: 'edit',
    id: targetNote.id,
    previous: targetNote.text,
    text: '项目代码统一使用两空格缩进与单引号。'
  });
  assert.equal(editRes.ok, true);
  assert.equal(editRes.notes[0].text, '项目代码统一使用两空格缩进与单引号。');
  assert.equal(editRes.notes[0].id, expectedNoteId('项目代码统一使用两空格缩进与单引号。'));
  assert.ok(fs.readFileSync(ruleFile, 'utf8').endsWith(customTail));

  const pauseRes = manageProjectMemory(root, { action: 'toggle', enabled: false });
  assert.equal(pauseRes.ok, true);
  assert.equal(pauseRes.enabled, false);
  const resumeRes = manageProjectMemory(root, { action: 'toggle', enabled: true });
  assert.equal(resumeRes.ok, true);
  assert.equal(resumeRes.enabled, true);
  assert.equal(resumeRes.notes.length, 2);
  assert.ok(fs.readFileSync(ruleFile, 'utf8').endsWith(customTail));

  const delSecond = manageProjectMemory(root, {
    action: 'delete',
    id: resumeRes.notes[1].id,
    previous: resumeRes.notes[1].text
  });
  assert.equal(delSecond.ok, true);
  assert.equal(delSecond.notes.length, 1);
  assert.ok(fs.readFileSync(ruleFile, 'utf8').endsWith(customTail));

  const delFirst = manageProjectMemory(root, {
    action: 'delete',
    id: delSecond.notes[0].id,
    previous: delSecond.notes[0].text
  });
  assert.equal(delFirst.ok, true);
  assert.equal(delFirst.notes.length, 0);
  assert.ok(fs.readFileSync(ruleFile, 'utf8').endsWith(customTail));

  const rereadEmpty = manageProjectMemory(root, { action: 'read' });
  assert.equal(rereadEmpty.ok, true);
  assert.equal(rereadEmpty.notes.length, 0);
});

test('R28-05A: 紧贴托管条目无空行尾块与 CRLF 尾块及 format 2 升级均无损保留', t => {
  const root = createTempProject(t, 'tail-adjacent-crlf');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  manageProjectMemory(root, { action: 'toggle', enabled: true });
  manageProjectMemory(root, { action: 'add', text: '接口字段统一采用驼峰命名。' });

  const adjacentTail = '## 紧邻备注\n请保持兼容性。';
  const rawLf = fs.readFileSync(ruleFile, 'utf8') + adjacentTail;
  const legacyV2 = rawLf.replace('"format":3', '"format":2');
  fs.writeFileSync(ruleFile, legacyV2.replace(/\n/g, '\r\n'), 'utf8');

  const upgraded = manageProjectMemory(root, { action: 'read' });
  assert.equal(upgraded.ok, true);
  assert.equal(upgraded.notes.length, 1);
  assert.equal(upgraded.notes[0].text, '接口字段统一采用驼峰命名。');

  const diskAfterUpgrade = fs.readFileSync(ruleFile, 'utf8');
  assert.ok(diskAfterUpgrade.includes('"format":3'));
  assert.ok(diskAfterUpgrade.endsWith(adjacentTail));
});

test('R28-05B: 托管列表区自身结构损坏与 capture 非回显尾块仍安全报 conflict 且不覆写文件', t => {
  const root = createTempProject(t, 'managed-corrupt');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  manageProjectMemory(root, { action: 'toggle', enabled: true });
  manageProjectMemory(root, { action: 'add', text: '第一条托管约定。' });
  manageProjectMemory(root, { action: 'add', text: '第二条托管约定。' });
  const healthyRaw = fs.readFileSync(ruleFile, 'utf8');

  const brokenBetween = healthyRaw.replace(
    '- 第一条托管约定。\n- 第二条托管约定。\n',
    '- 第一条托管约定。\n\n## 插入托管区中间的段落\n\n- 第二条托管约定。\n'
  );
  fs.writeFileSync(ruleFile, brokenBetween, 'utf8');
  assert.equal(manageProjectMemory(root, { action: 'read' }).code, 'conflict');
  assert.equal(manageProjectMemory(root, { action: 'add', text: '新条目尝试写入。' }).code, 'conflict');
  assert.equal(fs.readFileSync(ruleFile, 'utf8'), brokenBetween);

  const lengthMismatch = healthyRaw.replace('- 第一条托管约定。\n', '- 第一条托管约定被外部拉长了。\n');
  fs.writeFileSync(ruleFile, lengthMismatch, 'utf8');
  assert.equal(manageProjectMemory(root, { action: 'read' }).code, 'conflict');
  assert.equal(fs.readFileSync(ruleFile, 'utf8'), lengthMismatch);

  const injectedNewlineSameLen = healthyRaw.replace('- 第一条托管约定。\n', '- 第一条\n管约定。\n');
  fs.writeFileSync(ruleFile, injectedNewlineSameLen, 'utf8');
  assert.equal(manageProjectMemory(root, { action: 'read' }).code, 'conflict');

  fs.writeFileSync(ruleFile, healthyRaw + '\n## 手工尾块\n- 同事手工写的非回显内容。\n', 'utf8');
  const captureConflict = manageProjectMemory(root, {
    action: 'capture',
    turns: [{ at: Date.now() + 10, text: '记住：另一条完全无关的偏好。' }]
  });
  assert.equal(captureConflict.ok, false);
  assert.equal(captureConflict.code, 'conflict');
  assert.ok(fs.readFileSync(ruleFile, 'utf8').includes('同事手工写的非回显内容'));
});

test('R28-05C: edit 与 add 统一拦截敏感凭据密钥、重算 24 位 SHA-256 ID 并防重复碰撞', t => {
  const root = createTempProject(t, 'edit-hash-sensitive');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  manageProjectMemory(root, { action: 'toggle', enabled: true });

  const sensitiveSamples = [
    '部署时使用 api_key=abcd1234567890',
    '测试账号 password=my-secret-pass',
    '线上 client_secret: topsecret',
    '鉴权头写 Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    '配置 token=gh_token_12345',
    '默认登录密码是 123456',
    '服务端签名密钥放在环境变量里',
    '私钥文件保存在本地目录',
    '拉取地址 https://example.com/hook?key=abc',
    '模型调用使用 sk-proj-1234567890abcdef1234',
    '仓库令牌 ghp_1234567890abcdefghij123456',
    '云端凭据 AIzaSyD1234567890abcdefghijkl',
    '对象存储 AKIAIOSFODNN7EXAMPLE',
    '-----BEGIN RSA PRIVATE KEY-----'
  ];

  for (const bad of sensitiveSamples) {
    const addBlocked = manageProjectMemory(root, { action: 'add', text: bad });
    assert.equal(addBlocked.ok, false, `add should reject sensitive text: ${bad}`);
    assert.equal(addBlocked.code, 'invalid');
  }
  assert.equal(manageProjectMemory(root, { action: 'read' }).notes.length, 0);

  const aRes = manageProjectMemory(root, { action: 'add', text: '日志级别默认开启 info。' });
  const bRes = manageProjectMemory(root, { action: 'add', text: '单元测试统一使用临时目录。' });
  assert.equal(aRes.ok, true);
  assert.equal(bRes.ok, true);
  assert.equal(bRes.notes.length, 2);

  const noteA = bRes.notes[0];
  const noteB = bRes.notes[1];
  assert.equal(noteA.id, expectedNoteId(noteA.text));
  assert.equal(noteB.id, expectedNoteId(noteB.text));
  const diskBeforeSensitiveEdit = fs.readFileSync(ruleFile, 'utf8');

  for (const bad of sensitiveSamples) {
    const editBlocked = manageProjectMemory(root, {
      action: 'edit',
      id: noteA.id,
      previous: noteA.text,
      text: bad
    });
    assert.equal(editBlocked.ok, false, `edit should reject sensitive text: ${bad}`);
    assert.equal(editBlocked.code, 'invalid');
  }
  assert.equal(fs.readFileSync(ruleFile, 'utf8'), diskBeforeSensitiveEdit);

  const agentDir = path.join(root, '.agents', 'project-memory');
  const agentFile = path.join(agentDir, '2026-12-25-deploy.md');
  const agentInitial = '# Deploy notes\nKeep artifacts clean.\n';
  fs.writeFileSync(agentFile, agentInitial, 'utf8');
  const agentEditBlocked = manageProjectMemory(root, {
    action: 'edit',
    id: 'agent-file/2026-12-25-deploy.md',
    previous: agentInitial,
    text: '# Deploy notes\nUse api_key=123456\n'
  });
  assert.equal(agentEditBlocked.ok, false);
  assert.equal(agentEditBlocked.code, 'invalid');
  assert.equal(fs.readFileSync(agentFile, 'utf8'), agentInitial);

  const duplicateExact = manageProjectMemory(root, {
    action: 'edit',
    id: noteB.id,
    previous: noteB.text,
    text: noteA.text
  });
  assert.equal(duplicateExact.ok, false);
  assert.equal(duplicateExact.code, 'conflict');

  const duplicateFolded = manageProjectMemory(root, {
    action: 'edit',
    id: noteB.id,
    previous: noteB.text,
    text: '  日志级别默认开启\r\ninfo。  '
  });
  assert.equal(duplicateFolded.ok, false);
  assert.equal(duplicateFolded.code, 'conflict');

  const selfSameEdit = manageProjectMemory(root, {
    action: 'edit',
    id: noteA.id,
    previous: noteA.text,
    text: '  日志级别默认开启 info。  '
  });
  assert.equal(selfSameEdit.ok, true);
  assert.equal(selfSameEdit.notes[0].id, noteA.id);

  const nextText = '日志级别默认开启 warn 与 error。';
  const expectedNextId = expectedNoteId(nextText);
  assert.notEqual(expectedNextId, noteA.id);
  assert.equal(expectedNextId.length, 24);

  const edited = manageProjectMemory(root, {
    action: 'edit',
    id: noteA.id,
    previous: noteA.text,
    text: nextText
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.notes[0].text, nextText);
  assert.equal(edited.notes[0].id, expectedNextId);
  assert.equal('prevIds' in edited.notes[0], false);

  const reread = manageProjectMemory(root, { action: 'read' });
  assert.equal(reread.ok, true);
  assert.equal(reread.notes[0].id, expectedNextId);
  assert.equal(reread.notes[0].text, nextText);

  const editAgainWithNewId = manageProjectMemory(root, {
    action: 'edit',
    id: expectedNextId,
    previous: nextText,
    text: '日志级别默认开启 warn。'
  });
  assert.equal(editAgainWithNewId.ok, true);
  assert.equal(editAgainWithNewId.notes[0].id, expectedNoteId('日志级别默认开启 warn。'));

  const deleteByNewId = manageProjectMemory(root, {
    action: 'delete',
    id: editAgainWithNewId.notes[0].id,
    previous: '日志级别默认开启 warn。'
  });
  assert.equal(deleteByNewId.ok, true);
  const remainingChatNotes = deleteByNewId.notes.filter(n => n.source === 'chat');
  assert.equal(remainingChatNotes.length, 1);
  assert.equal(remainingChatNotes[0].id, noteB.id);
});

function createProjectMemoryTestHarness() {
  const docListeners = new Map();
  const makeEvent = (type, init = {}) => {
    const ev = {
      type,
      bubbles: init.bubbles !== false,
      cancelable: init.cancelable !== false,
      key: init.key || '',
      keyCode: init.keyCode ?? 0,
      isComposing: Boolean(init.isComposing),
      detail: init.detail,
      target: null,
      currentTarget: null,
      defaultPrevented: false,
      propagationStopped: false,
      immediatePropagationStopped: false,
      preventDefault() { ev.defaultPrevented = true; },
      stopPropagation() { ev.propagationStopped = true; },
      stopImmediatePropagation() {
        ev.propagationStopped = true;
        ev.immediatePropagationStopped = true;
      }
    };
    return ev;
  };

  let doc;
  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      ownerDocument: null,
      parentElement: null,
      parentNode: null,
      children: [],
      childNodes: [],
      scrollTop: 0,
      value: '',
      title: '',
      type: '',
      disabled: false,
      checked: false,
      hidden: false,
      open: false,
      isConnected: true,
      tabIndex: 0,
      maxLength: 0,
      classList: {
        add(...cs) { cs.forEach(c => classes.add(c)); },
        remove(...cs) { cs.forEach(c => classes.delete(c)); },
        contains(c) { return classes.has(c); }
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      },
      _text: '',
      get textContent() {
        if (node.childNodes.length) return node.childNodes.map(c => c.textContent || '').join('');
        return node._text;
      },
      set textContent(v) {
        node.children = [];
        node.childNodes = [];
        node._text = String(v ?? '');
      },
      get innerHTML() { return node._innerHTML || ''; },
      set innerHTML(v) { node._innerHTML = String(v ?? ''); },
      get childElementCount() { return node.children.length; },
      get firstElementChild() { return node.children[0] || null; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id') node.id = val;
      },
      getAttribute(k) {
        const key = String(k);
        if (attrs.has(key)) return attrs.get(key);
        if (key === 'id' && node.id) return node.id;
        return null;
      },
      hasAttribute(k) { return attrs.has(String(k)) || (String(k) === 'id' && Boolean(node.id)); },
      removeAttribute(k) {
        attrs.delete(String(k));
        if (String(k) === 'id') node.id = '';
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          if (item.nodeType === 11) {
            for (const ch of item.childNodes.slice()) node.append(ch);
            continue;
          }
          if (item.parentNode) {
            item.parentNode.children = item.parentNode.children.filter(x => x !== item);
            item.parentNode.childNodes = item.parentNode.childNodes.filter(x => x !== item);
          }
          item.parentNode = node;
          item.parentElement = node;
          item.isConnected = node.isConnected;
          node.childNodes.push(item);
          if (item.nodeType === 1) node.children.push(item);
        }
      },
      prepend(...items) {
        for (const item of items.slice().reverse()) {
          if (!item) continue;
          item.parentNode = node;
          item.parentElement = node;
          item.isConnected = node.isConnected;
          node.childNodes.unshift(item);
          if (item.nodeType === 1) node.children.unshift(item);
        }
      },
      replaceChildren(...items) {
        for (const old of node.childNodes) {
          old.parentNode = null;
          old.parentElement = null;
          old.isConnected = false;
        }
        node.children = [];
        node.childNodes = [];
        node.append(...items);
      },
      remove() {
        if (node.parentNode) {
          node.parentNode.children = node.parentNode.children.filter(x => x !== node);
          node.parentNode.childNodes = node.parentNode.childNodes.filter(x => x !== node);
        }
        node.parentNode = null;
        node.parentElement = null;
        node.isConnected = false;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      matches(sel) {
        const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
          if (p.startsWith('#') && node.id === p.slice(1)) return true;
          if (p.startsWith('.') && node.classList.contains(p.slice(1))) return true;
          if (/^[a-zA-Z0-9]+$/.test(p) && node.tagName === p.toUpperCase()) return true;
          const mAttr = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(p);
          if (mAttr) {
            if (mAttr[2] !== undefined) {
              if (node.getAttribute(mAttr[1]) === mAttr[2]) return true;
            } else if (node.hasAttribute(mAttr[1])) {
              return true;
            }
          }
        }
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur && cur.nodeType === 1) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.set(type, listeners.get(type).filter(f => f !== fn));
      },
      dispatchEvent(ev) {
        if (!ev.target) ev.target = node;
        let cur = node;
        while (cur) {
          ev.currentTarget = cur;
          const list = (cur === doc ? docListeners.get(ev.type) : cur.__listeners?.get(ev.type)) || [];
          for (const fn of list.slice()) {
            fn(ev);
            if (ev.immediatePropagationStopped) break;
          }
          if (!ev.bubbles || ev.propagationStopped) break;
          cur = cur === doc ? null : (cur.parentElement || doc);
        }
        return !ev.defaultPrevented;
      },
      click() {
        const ev = makeEvent('click', { bubbles: true });
        node.dispatchEvent(ev);
      },
      focus() { doc.activeElement = node; },
      showModal() { node.open = true; },
      close() {
        if (!node.open) return;
        node.open = false;
        node.dispatchEvent(makeEvent('close', { bubbles: false }));
      },
      getBoundingClientRect() { return { left: 10, top: 10, right: 500, bottom: 400, width: 490, height: 390 }; },
      __listeners: listeners
    };
    node.ownerDocument = doc;
    return node;
  };

  doc = {
    nodeType: 9,
    visibilityState: 'visible',
    hidden: false,
    activeElement: null,
    defaultView: { location: { pathname: '/', search: '', href: 'http://localhost/' } },
    createElement(tag) { return makeNode(tag); },
    createElementNS(_ns, tag) { return makeNode(tag); },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text ?? ''), parentNode: null, parentElement: null, isConnected: true };
    },
    createDocumentFragment() {
      const frag = {
        nodeType: 11,
        children: [],
        childNodes: [],
        append(...items) {
          for (const item of items) {
            if (!item) continue;
            frag.childNodes.push(item);
            if (item.nodeType === 1) frag.children.push(item);
          }
        }
      };
      return frag;
    },
    getElementById(id) {
      const walk = (n) => {
        if (!n) return null;
        if (n.id === id) return n;
        for (const ch of n.children || []) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.head) || walk(doc.body);
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter(f => f !== fn));
    },
    dispatchEvent(ev) {
      if (!ev.target) ev.target = doc;
      ev.currentTarget = doc;
      for (const fn of (docListeners.get(ev.type) || []).slice()) {
        fn(ev);
        if (ev.immediatePropagationStopped) break;
      }
      return !ev.defaultPrevented;
    }
  };
  doc.documentElement = makeNode('HTML');
  doc.head = makeNode('HEAD');
  doc.body = makeNode('BODY');
  doc.documentElement.append(doc.head, doc.body);

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; }
    observe() { }
    disconnect() { }
  }

  const sandbox = {
    document: doc,
    window: doc.defaultView,
    MutationObserver: FakeMutationObserver,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
        this.bubbles = Boolean(init.bubbles);
      }
    },
    URLSearchParams,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance: { now: () => Date.now() },
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    console
  };
  sandbox.globalThis = sandbox;
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'project-memory.js'), 'utf8');
  vm.runInNewContext(src, sandbox);
  return { doc, sandbox, makeEvent };
}

test('R28-06: 编辑态与弹窗在 IME isComposing / keyCode===229 按 Esc 不退出编辑态不丢草稿，普通 Esc 正常退出且不误冒泡', async t => {
  const { doc, sandbox, makeEvent } = createProjectMemoryTestHarness();
  const env = doc.createElement('section');
  doc.body.append(env);

  let notes = [
    { id: expectedNoteId('第一条笔记'), source: 'chat', at: 1000, text: '第一条笔记', path: '/tmp/a' },
    { id: expectedNoteId('第二条笔记'), source: 'chat', at: 2000, text: '第二条笔记', path: '/tmp/a' }
  ];

  const ctrl = sandbox.createProjectMemory({
    language: () => 'zh-CN',
    dateLocale: () => 'zh-CN',
    t: k => k,
    isPluginMode: () => false,
    conversation: () => 'conv-ime-1',
    openSettings() { },
    request: async (req) => {
      if (req.action === 'standalone-status') return { ok: true, enabled: false, supported: true };
      if (req.action === 'edit') {
        const idx = notes.findIndex(n => n.id === req.id);
        assert.ok(idx >= 0);
        const nextText = String(req.text || '').trim();
        notes[idx] = { ...notes[idx], id: expectedNoteId(nextText), text: nextText };
      }
      return { ok: true, enabled: true, project: 'DemoProj', workspacePath: '/tmp/demo', notes: notes.slice() };
    }
  });
  t.after(() => ctrl.dispose());

  let docEscapeBubbledCount = 0;
  doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') docEscapeBubbledCount += 1;
  });

  doc.dispatchEvent(new sandbox.CustomEvent('ag-conversation-environment', {
    detail: { container: env, conversation: 'conv-ime-1', remote: false, close() { } }
  }));
  await new Promise(r => setTimeout(r, 20));

  const openBtn = env.querySelector('button');
  assert.ok(openBtn);
  openBtn.click();
  await new Promise(r => setTimeout(r, 30));

  const dialog = doc.querySelector('dialog');
  assert.ok(dialog && dialog.open);

  const noteBtns = dialog.querySelectorAll('.ag-ws-note');
  assert.equal(noteBtns.length, 2);
  noteBtns[1].click();
  const detailPane = () => dialog.querySelector('.ag-ws-detail');
  const editBtn = detailPane().querySelectorAll('button').find(b => b.textContent === 'Edit');
  assert.ok(editBtn);
  editBtn.click();

  const textarea = dialog.querySelector('.ag-ws-edit');
  assert.ok(textarea);
  textarea.value = '正在用中文输入法编辑的未保存草稿';

  const imeComposingEsc = makeEvent('keydown', { key: 'Escape', keyCode: 27, isComposing: true });
  textarea.dispatchEvent(imeComposingEsc);
  assert.equal(dialog.querySelector('.ag-ws-edit'), textarea);
  assert.equal(textarea.value, '正在用中文输入法编辑的未保存草稿');
  assert.equal(dialog.open, true);
  assert.equal(docEscapeBubbledCount, 0);

  const imeKey229Esc = makeEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: false });
  textarea.dispatchEvent(imeKey229Esc);
  assert.equal(dialog.querySelector('.ag-ws-edit'), textarea);
  assert.equal(textarea.value, '正在用中文输入法编辑的未保存草稿');
  assert.equal(dialog.open, true);
  assert.equal(docEscapeBubbledCount, 0);

  textarea.dispatchEvent(makeEvent('compositionstart', { bubbles: true }));
  const composingEscAfterStart = makeEvent('keydown', { key: 'Escape', keyCode: 27, isComposing: false });
  textarea.dispatchEvent(composingEscAfterStart);
  const nativeCancelDuringIme = makeEvent('cancel', { bubbles: false });
  dialog.dispatchEvent(nativeCancelDuringIme);
  assert.equal(nativeCancelDuringIme.defaultPrevented, true);
  assert.equal(dialog.querySelector('.ag-ws-edit'), textarea);
  assert.equal(textarea.value, '正在用中文输入法编辑的未保存草稿');
  assert.equal(dialog.open, true);
  textarea.dispatchEvent(makeEvent('compositionend', { bubbles: true }));

  const dialogDirectImeEsc = makeEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true });
  dialog.dispatchEvent(dialogDirectImeEsc);
  assert.equal(dialog.querySelector('.ag-ws-edit'), textarea);
  assert.equal(textarea.value, '正在用中文输入法编辑的未保存草稿');
  assert.equal(docEscapeBubbledCount, 0);

  const plainEsc = makeEvent('keydown', { key: 'Escape', keyCode: 27, isComposing: false });
  textarea.dispatchEvent(plainEsc);
  assert.equal(plainEsc.defaultPrevented, true);
  assert.equal(plainEsc.propagationStopped, true);
  assert.equal(docEscapeBubbledCount, 0);
  assert.equal(dialog.querySelector('.ag-ws-edit'), null);
  assert.equal(dialog.open, true);

  const editBtn2 = detailPane().querySelectorAll('button').find(b => b.textContent === 'Edit');
  assert.ok(editBtn2);
  editBtn2.click();
  const textarea2 = dialog.querySelector('.ag-ws-edit');
  textarea2.value = '第一条笔记已重算哈希';
  const saveBtn = detailPane().querySelectorAll('button').find(b => b.textContent === 'Save');
  saveBtn.click();
  await new Promise(r => setTimeout(r, 30));

  const detailHeading = detailPane().querySelector('h3');
  assert.equal(detailHeading?.textContent, '第一条笔记已重算哈希');
});
