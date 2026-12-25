'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const batchEngine = require('../lib/meter-session-batch');
const batchUiModule = require('../src/renderer/session-batch-manager');

const {
  BATCH_META_FILENAME,
  USER_TAGS_FILENAME,
  VALID_SESSION_STATUSES,
  assertSafeBatchDirectory,
  resolveBatchStateDir,
  resolveBatchAppDataDirs,
  computeFileSha256Sync,
  scanDirectoryManifestSync,
  issueBatchConfirmToken,
  previewBatchImpact,
  previewBatchImpactAsync,
  verifyBackupIntegrity,
  batchSetPinned,
  batchSetArchived,
  batchUpdateTags,
  batchSetStatus,
  batchExportSessions,
  buildBatchHandoffBrief,
  batchMigrateSessionsProject,
  batchDeleteSessionsWithBackup,
  undoBatchTransaction,
  getSessionBatchState,
  dispatchSessionBatchAction,
  handleSessionBatchAction
} = batchEngine;

function createIsolatedBatchSandbox(t) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-session-batch-mig-'));
  const stateDir = path.join(rootDir, 'plugin-state');
  const appDataDir = path.join(rootDir, 'mock-appdata');
  const exportDir = path.join(rootDir, 'exports');
  const project1Dir = path.join(rootDir, 'workspaces', 'project-alpha');
  const project2Dir = path.join(rootDir, 'workspaces', 'project-beta');
  const project3Dir = path.join(rootDir, 'workspaces', 'project-gamma');

  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'brain'), { recursive: true });
  fs.mkdirSync(exportDir, { recursive: true });
  fs.mkdirSync(project1Dir, { recursive: true });
  fs.mkdirSync(project2Dir, { recursive: true });
  fs.mkdirSync(project3Dir, { recursive: true });

  t.after(() => {
    try {
      fs.rmSync(rootDir, { recursive: true, force: true });
    } catch { }
  });

  return {
    rootDir,
    stateDir,
    appDataDir,
    exportDir,
    project1Dir,
    project2Dir,
    project3Dir,
    opts: { stateDir, appDataDir, enforceSandbox: true }
  };
}

function buildMockPngBuffer(seedText) {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const deterministicPayload = crypto.createHash('sha512').update(seedText, 'utf8').digest();
  const extraBlock = Buffer.alloc(4096);
  for (let i = 0; i < extraBlock.length; i += 1) {
    extraBlock[i] = (deterministicPayload[i % deterministicPayload.length] + (i & 0xff)) & 0xff;
  }
  return Buffer.concat([pngHeader, deterministicPayload, extraBlock]);
}

function seedMockSession(sandbox, spec) {
  const {
    sessionId,
    title,
    projectDir,
    assistantReply = '已完成模块架构设计与校验。'
  } = spec;

  const sessionDir = path.join(sandbox.appDataDir, 'brain', sessionId);
  const logsDir = path.join(sessionDir, '.system_generated', 'logs');
  const uploadDir = path.join(sessionDir, '.user_uploaded');
  const emptyScratchDir = path.join(sessionDir, 'scratch', 'empty-cache');

  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.mkdirSync(emptyScratchDir, { recursive: true });

  const transcriptLines = [
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 0,
      created_at: '2026-12-24T08:00:00.000Z',
      content: `<USER_REQUEST>\n${title}\n</USER_REQUEST>`
    }),
    JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-24T08:00:05.000Z',
      model: 'Gemini Carbon (High)',
      thinking: '正在分析沙盒目录与哈希校验策略',
      content: `${assistantReply}\n\n\`\`\`js\nconst ok = true;\n\`\`\``
    })
  ];
  const transcriptPath = path.join(logsDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, `${transcriptLines.join('\n')}\n`, 'utf8');

  const imgPath = path.join(uploadDir, 'img.png');
  fs.writeFileSync(imgPath, buildMockPngBuffer(`${sessionId}:${title}`));

  const artifactPath = path.join(sessionDir, 'artifact.md');
  fs.writeFileSync(
    artifactPath,
    `# ${title}\n\n- Session: ${sessionId}\n- Checksum Anchor: ${crypto.createHash('sha256').update(sessionId).digest('hex')}\n`,
    'utf8'
  );

  const projectBinding = batchEngine.normalizeProjectBinding(projectDir);
  const wsMetaPath = path.join(sessionDir, 'workspace.json');
  fs.writeFileSync(
    wsMetaPath,
    JSON.stringify({
      schemaVersion: 1,
      sessionId,
      projectUri: projectBinding.projectUri,
      workspaceUri: projectBinding.projectUri,
      workspaceRoot: projectBinding.workspaceRoot,
      projectName: projectBinding.projectName
    }, null, 2) + '\n',
    'utf8'
  );

  const initialManifest = scanDirectoryManifestSync(sessionDir);
  return {
    sessionId,
    sessionDir,
    transcriptPath,
    imgPath,
    artifactPath,
    wsMetaPath,
    projectBinding,
    initialManifest
  };
}

function createLightweightDomHarness() {
  class MiniElement {
    constructor(tagName, ownerDoc) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
      this.listeners = new Map();
      this._id = '';
      this._className = '';
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
      this.href = '';
      this.download = '';
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length
        ? this.parentElement.children[idx + 1]
        : null;
    }

    get id() {
      return this._id;
    }

    set id(val) {
      this._id = String(val || '');
      if (this._id) this.attributes.set('id', this._id);
      else this.attributes.delete('id');
    }

    get className() {
      return this._className;
    }

    set className(val) {
      this._className = String(val || '');
      if (this._className) this.attributes.set('class', this._className);
      else this.attributes.delete('class');
    }

    get classList() {
      const self = this;
      return {
        add(...tokens) {
          const set = new Set(self._className.split(/\s+/).filter(Boolean));
          for (const tk of tokens) if (tk) set.add(tk);
          self.className = Array.from(set).join(' ');
        },
        remove(...tokens) {
          const set = new Set(self._className.split(/\s+/).filter(Boolean));
          for (const tk of tokens) set.delete(tk);
          self.className = Array.from(set).join(' ');
        },
        contains(tk) {
          return self._className.split(/\s+/).filter(Boolean).includes(tk);
        }
      };
    }

    get textContent() {
      if (this.children.length > 0) {
        return this.children.map((c) => c.textContent).join('');
      }
      return this._textContent;
    }

    set textContent(val) {
      this.children = [];
      this._textContent = String(val ?? '');
      this._innerHTML = this._textContent;
    }

    get innerHTML() {
      if (this.children.length > 0) {
        return this.children.map((c) => c.outerHTML).join('');
      }
      return this._innerHTML;
    }

    set innerHTML(html) {
      this.children = [];
      const str = String(html ?? '');
      this._innerHTML = str;
      this._textContent = str.replace(/<[^>]+>/g, '');
      const spanRegex = /<(span|svg)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match;
      let matchedAny = false;
      while ((match = spanRegex.exec(str)) !== null) {
        matchedAny = true;
        const child = new MiniElement(match[1], this.ownerDocument);
        const attrPart = match[2] || '';
        const attrRe = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrPart)) !== null) {
          child.setAttribute(am[1], am[2]);
        }
        if (match[1].toLowerCase() === 'span') {
          child.textContent = match[3].replace(/<[^>]+>/g, '');
        } else {
          child._innerHTML = match[3];
        }
        child.parentElement = this;
        this.children.push(child);
      }
      if (!matchedAny && str === '') {
        this._textContent = '';
      }
    }

    get outerHTML() {
      const attrs = Array.from(this.attributes.entries())
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
      const open = attrs ? `<${this.tagName.toLowerCase()} ${attrs}>` : `<${this.tagName.toLowerCase()}>`;
      return `${open}${this.innerHTML}</${this.tagName.toLowerCase()}>`;
    }

    setAttribute(name, value) {
      const key = String(name);
      const val = String(value);
      this.attributes.set(key, val);
      if (key === 'id') this._id = val;
      if (key === 'class') this._className = val;
      if (key === 'href') this.href = val;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = val;
      }
    }

    getAttribute(name) {
      const key = String(name);
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    hasAttribute(name) {
      return this.attributes.has(String(name));
    }

    removeAttribute(name) {
      const key = String(name);
      this.attributes.delete(key);
      if (key === 'id') this._id = '';
      if (key === 'class') this._className = '';
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!newNode) return newNode;
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      if (newNode.parentElement) newNode.remove();
      newNode.parentElement = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }

    dispatchEvent(eventObj = {}) {
      const type = eventObj.type || 'click';
      let stopped = false;
      const ev = {
        ...eventObj,
        type,
        target: eventObj.target || this,
        preventDefault() { ev.defaultPrevented = true; },
        stopPropagation() { stopped = true; }
      };
      let cur = this;
      while (cur && !stopped) {
        const list = cur.listeners.get(type) || [];
        for (const fn of [...list]) {
          fn(ev);
          if (stopped) break;
        }
        cur = cur.parentElement;
      }
      return !ev.defaultPrevented;
    }

    click(extraEventProps = {}) {
      return this.dispatchEvent({ type: 'click', ...extraEventProps });
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
      const results = [];
      function walk(node) {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, selector)) results.push(ch);
          walk(ch);
        }
      }
      walk(this);
      return results;
    }
  }

  function matchesSingleCompound(el, compound) {
    const trimmed = compound.trim();
    if (!trimmed) return false;

    const attrRe = /\[([a-zA-Z0-9_:-]+)(?:(\*=|=)"([^"]*)")?\]/g;
    let stripped = trimmed;
    let m;
    while ((m = attrRe.exec(trimmed)) !== null) {
      const attrName = m[1];
      const op = m[2];
      const expected = m[3];
      const actual = el.getAttribute(attrName);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== expected) return false;
      } else if (op === '*=') {
        if (actual === null || !actual.includes(expected)) return false;
      }
      stripped = stripped.replace(m[0], '');
    }

    const idMatch = stripped.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      stripped = stripped.replace(idMatch[0], '');
    }

    const classMatches = stripped.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsToken of classMatches) {
      const clsName = clsToken.slice(1);
      if (!el.classList.contains(clsName)) return false;
      stripped = stripped.replace(clsToken, '');
    }

    const tagPart = stripped.trim();
    if (tagPart && tagPart !== '*') {
      if (el.tagName !== tagPart.toUpperCase()) return false;
    }
    return true;
  }

  function matchesSelectorList(el, selectorList) {
    const parts = String(selectorList || '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts.some((part) => matchesSingleCompound(el, part));
  }

  const docListeners = new Map();
  const doc = {
    activeElement: null,
    createElement(tag) {
      return new MiniElement(tag, doc);
    },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(eventObj = {}) {
      const ev = {
        type: '',
        target: doc.body,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...eventObj
      };
      const set = docListeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
      return !ev.defaultPrevented;
    }
  };

  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { document: doc, window: { document: doc } };
}

test('安全铁律护栏：测试态严禁缺省回退或访问非 os.tmpdir() 及宿主机真实会话目录', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);

  assert.throws(
    () => resolveBatchStateDir({ enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => resolveBatchAppDataDirs({ enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );

  const rootDrive = path.parse(sandbox.rootDir).root;
  assert.throws(
    () => assertSafeBatchDirectory(rootDrive, 'stateDir', { enforceSandbox: true }),
    (err) => err.code === 'UNSAFE_ROOT_DIRECTORY'
  );

  const outsideFakePath = path.join(rootDrive, 'NonTempForbiddenFolder', 'ag-sessions');
  assert.throws(
    () => assertSafeBatchDirectory(outsideFakePath, 'appDataDir', { enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );

  assert.throws(
    () => batchSetPinned({ sessionIds: ['../escape-dir'] }, sandbox.opts),
    (err) => err.code === 'INVALID_SESSION_ID'
  );
});

test('批量置顶/取消置顶、批量归档清理与 #tag 归一化及 9 态标记（含共享标签索引与一键撤销）', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: '11111111-1111-4111-8111-111111111111',
    title: '重构虚拟列表渲染管线',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: '22222222-2222-4222-8222-222222222222',
    title: '优化配额看板动画帧率',
    projectDir: sandbox.project1Dir
  });

  const pinRes = batchSetPinned({ sessionIds: [s1.sessionId, s2.sessionId], pinned: true }, sandbox.opts);
  assert.equal(pinRes.ok, true);
  assert.equal(pinRes.count, 2);
  let state = getSessionBatchState(sandbox.opts);
  assert.equal(state.sessions[s1.sessionId].pinned, true);
  assert.equal(state.sessions[s2.sessionId].pinned, true);

  const unpinS2 = batchSetPinned({ sessionIds: [s2.sessionId], pinned: false }, sandbox.opts);
  assert.equal(unpinS2.ok, true);
  assert.equal(getSessionBatchState(sandbox.opts).sessions[s2.sessionId].pinned, false);

  const undoUnpin = undoBatchTransaction(unpinS2.txId, sandbox.opts);
  assert.equal(undoUnpin.ok, true);
  assert.equal(getSessionBatchState(sandbox.opts).sessions[s2.sessionId].pinned, true);

  const tagRes = batchUpdateTags({
    sessionIds: [s1.sessionId, s2.sessionId],
    mode: 'add',
    tags: ['#Frontend', '  ##URGENT ', '#Bug Fix', 'frontend']
  }, sandbox.opts);
  assert.equal(tagRes.ok, true);
  assert.deepEqual(tagRes.tagsBySession[s1.sessionId], ['frontend', 'urgent', 'bug-fix']);
  assert.deepEqual(tagRes.tagIndex.frontend.sort(), [s1.sessionId, s2.sessionId].sort());

  const rawUserTags = JSON.parse(fs.readFileSync(path.join(sandbox.stateDir, USER_TAGS_FILENAME), 'utf8'));
  assert.deepEqual(rawUserTags.sessions[s1.sessionId], ['frontend', 'urgent', 'bug-fix']);

  const removeTagRes = batchUpdateTags({
    sessionIds: [s1.sessionId],
    mode: 'remove',
    tags: '#urgent'
  }, sandbox.opts);
  assert.equal(removeTagRes.ok, true);
  assert.deepEqual(removeTagRes.tagsBySession[s1.sessionId], ['frontend', 'bug-fix']);

  for (const validStatus of VALID_SESSION_STATUSES) {
    const stRes = batchSetStatus({ sessionIds: [s1.sessionId], status: validStatus }, sandbox.opts);
    assert.equal(stRes.ok, true);
    assert.equal(stRes.status, validStatus);
  }
  const badSt = batchSetStatus({ sessionIds: [s1.sessionId], status: 'unknown_magic_state' }, sandbox.opts);
  assert.equal(badSt.ok, false);
  assert.equal(badSt.code, 'INVALID_STATUS');

  const unconfirmedCleanup = batchSetArchived({
    sessionIds: [s2.sessionId],
    archived: true,
    cleanup: true
  }, sandbox.opts);
  assert.equal(unconfirmedCleanup.ok, false);
  assert.equal(unconfirmedCleanup.code, 'CONFIRMATION_REQUIRED');
  assert.equal(fs.existsSync(s2.sessionDir), true);

  const cleanupToken = issueBatchConfirmToken({ action: 'archive_cleanup', sessionIds: [s2.sessionId] });
  const confirmedCleanup = batchSetArchived({
    sessionIds: [s2.sessionId],
    archived: true,
    cleanup: true,
    unpinOnArchive: true,
    confirmed: true,
    confirmToken: cleanupToken
  }, sandbox.opts);
  assert.equal(confirmedCleanup.ok, true);
  assert.equal(fs.existsSync(s2.sessionDir), false);
  assert.equal(getSessionBatchState(sandbox.opts).sessions[s2.sessionId].archived, true);

  const undoCleanup = undoBatchTransaction(confirmedCleanup.txId, sandbox.opts);
  assert.equal(undoCleanup.ok, true);
  assert.equal(fs.existsSync(s2.sessionDir), true);
  const restoredS2Scan = scanDirectoryManifestSync(s2.sessionDir);
  assert.deepEqual(
    restoredS2Scan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s2.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );
});

test('批量多格式导出 (MD / HTML / JSON)：逐文件落盘字节数与 SHA-256 核验及免改盘汇总返回', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'aaaaaaaa-1111-4111-8111-111111111111',
    title: '上下文窗口压缩算法',
    projectDir: sandbox.project1Dir,
    assistantReply: '采用增量滑动摘要策略，保留最近 6 轮完整工具输出。'
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'bbbbbbbb-2222-4222-8222-222222222222',
    title: '跨项目迁移哈希树设计',
    projectDir: sandbox.project2Dir,
    assistantReply: '每个文件采用 64KB 固定缓冲流式计算 SHA-256。'
  });

  batchUpdateTags({ sessionIds: [s1.sessionId], tags: ['#architecture', '#core'] }, sandbox.opts);
  batchSetStatus({ sessionIds: [s1.sessionId, s2.sessionId], status: 'shipped' }, sandbox.opts);

  for (const fmt of ['md', 'html', 'json']) {
    const fmtDir = path.join(sandbox.exportDir, fmt);
    const expRes = await batchExportSessions({
      sessionIds: [s1.sessionId, s2.sessionId],
      format: fmt,
      outputDir: fmtDir,
      bundle: true,
      includeThinking: true
    }, sandbox.opts);

    assert.equal(expRes.ok, true);
    assert.equal(expRes.exportedCount, 2);
    assert.equal(expRes.files.length, 2);
    assert.ok(expRes.bundlePath && fs.existsSync(expRes.bundlePath));

    for (const fileRec of expRes.files) {
      assert.equal(fs.existsSync(fileRec.savedPath), true);
      const diskDigest = computeFileSha256Sync(fileRec.savedPath);
      assert.equal(diskDigest.size, fileRec.byteLength);
      assert.equal(diskDigest.sha256, fileRec.sha256);
      assert.ok(diskDigest.size > 64);
    }

    const bundleDigest = computeFileSha256Sync(expRes.bundlePath);
    assert.equal(bundleDigest.size, expRes.bundleByteLength);
    assert.equal(bundleDigest.sha256, expRes.bundleSha256);

    const bundleText = fs.readFileSync(expRes.bundlePath, 'utf8');
    assert.ok(bundleText.includes('上下文窗口压缩算法'));
    assert.ok(bundleText.includes('跨项目迁移哈希树设计'));
    assert.ok(bundleText.includes('#architecture'));
  }

  const inlineRes = await dispatchSessionBatchAction({
    action: 'export',
    sessionIds: [s1.sessionId, s2.sessionId],
    format: 'json'
  }, sandbox.opts);
  assert.equal(inlineRes.ok, true);
  assert.equal(typeof inlineRes.content, 'string');
  assert.equal(Buffer.byteLength(inlineRes.content, 'utf8'), inlineRes.bundleByteLength);
  const parsedInline = JSON.parse(inlineRes.content);
  assert.equal(parsedInline.sessionCount, 2);
});

test('跨项目会话批量迁移 (Project1 -> Project2)：令牌防篡改、SHA-256 零丢失校验与一键无损撤销', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'c1111111-1111-4111-8111-111111111111',
    title: '迁移会话一：包含二进制截图与报告',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'c2222222-2222-4222-8222-222222222222',
    title: '迁移会话二：多级产物目录',
    projectDir: sandbox.project1Dir
  });
  const s3Untouched = seedMockSession(sandbox, {
    sessionId: 'c3333333-3333-4333-8333-333333333333',
    title: '保留在原项目的对照组会话',
    projectDir: sandbox.project1Dir
  });

  const preview = previewBatchImpact({
    action: 'migrate_project',
    sessionIds: [s1.sessionId, s2.sessionId],
    targetProject: sandbox.project2Dir
  }, sandbox.opts);
  assert.equal(preview.ok, true);
  assert.equal(preview.sessionCount, 2);
  assert.ok(preview.totalBytes > 8000);

  const tamperedProjectRes = batchMigrateSessionsProject({
    sessionIds: [s1.sessionId, s2.sessionId],
    targetProject: sandbox.project3Dir,
    confirmed: true,
    confirmToken: preview.confirmToken
  }, sandbox.opts);
  assert.equal(tamperedProjectRes.ok, false);
  assert.equal(tamperedProjectRes.code, 'CONFIRM_TOKEN_MISMATCH');

  const migRes = batchMigrateSessionsProject({
    sessionIds: [s1.sessionId, s2.sessionId],
    sourceProject: sandbox.project1Dir,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: preview.confirmToken
  }, sandbox.opts);
  assert.equal(migRes.ok, true);
  assert.equal(migRes.count, 2);

  const backupCheck = verifyBackupIntegrity(migRes.txId, sandbox.opts);
  assert.equal(backupCheck.ok, true);
  assert.ok(backupCheck.manifest.transcriptBrainIndex[s1.sessionId].transcriptSha256);

  const expectedProj2Uri = batchEngine.normalizeProjectBinding(sandbox.project2Dir).projectUri;
  const stateAfterMig = getSessionBatchState(sandbox.opts);
  assert.equal(stateAfterMig.workspaceMap[s1.sessionId].projectUri, expectedProj2Uri);
  assert.equal(stateAfterMig.workspaceMap[s2.sessionId].projectUri, expectedProj2Uri);

  for (const seeded of [s1, s2]) {
    const wsDisk = JSON.parse(fs.readFileSync(seeded.wsMetaPath, 'utf8'));
    assert.equal(wsDisk.projectUri, expectedProj2Uri);
    assert.equal(wsDisk.previousProjectUri, seeded.projectBinding.projectUri);

    for (const origFile of seeded.initialManifest.files) {
      if (origFile.relPath === 'workspace.json') continue;
      const curDigest = computeFileSha256Sync(path.join(seeded.sessionDir, ...origFile.relPath.split('/')));
      assert.equal(curDigest.size, origFile.size);
      assert.equal(curDigest.sha256, origFile.sha256);
    }
  }

  const s3Current = scanDirectoryManifestSync(s3Untouched.sessionDir);
  assert.deepEqual(
    s3Current.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s3Untouched.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );

  const undoMig = undoBatchTransaction(migRes.txId, sandbox.opts);
  assert.equal(undoMig.ok, true);
  for (const seeded of [s1, s2]) {
    const afterUndoScan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      afterUndoScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }
  assert.equal(getSessionBatchState(sandbox.opts).workspaceMap[s1.sessionId], undefined);
});

test('跨项目迁移中途故障注入与字节损坏模拟：触发 SHA-256 校验失败并立即 100% 自动回滚', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'd1111111-1111-4111-8111-111111111111',
    title: '事务回滚测试会话 1',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'd2222222-2222-4222-8222-222222222222',
    title: '事务回滚测试会话 2',
    projectDir: sandbox.project1Dir
  });
  const s3 = seedMockSession(sandbox, {
    sessionId: 'd3333333-3333-4333-8333-333333333333',
    title: '事务回滚测试会话 3',
    projectDir: sandbox.project1Dir
  });

  const ids = [s1.sessionId, s2.sessionId, s3.sessionId];
  const token = issueBatchConfirmToken({
    action: 'migrate_project',
    sessionIds: ids,
    targetProject: sandbox.project2Dir
  });

  const corruptRes = batchMigrateSessionsProject({
    sessionIds: ids,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    faultHook(ctx) {
      if (ctx.phase === 'after_migrate_session_write' && ctx.index === 1) {
        fs.appendFileSync(path.join(ctx.sessionDir, 'artifact.md'), 'CORRUPTED_BYTE', 'utf8');
      }
    }
  });

  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.code, 'SHA256_INTEGRITY_MISMATCH');
  assert.equal(corruptRes.rolledBack, true);

  for (const seeded of [s1, s2, s3]) {
    const scanAfterRollback = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scanAfterRollback.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  const ioFailRes = batchMigrateSessionsProject({
    sessionIds: ids,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    faultHook(ctx) {
      if (ctx.phase === 'before_commit_meta') {
        const err = new Error('Simulated ENOSPC disk full during meta commit');
        err.code = 'ENOSPC';
        throw err;
      }
    }
  });

  assert.equal(ioFailRes.ok, false);
  assert.equal(ioFailRes.code, 'ENOSPC');
  assert.equal(ioFailRes.rolledBack, true);

  for (const seeded of [s1, s2, s3]) {
    const scanAfterRollback = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scanAfterRollback.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }
});

test('批量安全删除自动备份保险箱与 undoBatchTransaction 100% SHA-256 字节级无损恢复', (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'e1111111-1111-4111-8111-111111111111',
    title: '待删除高价值实验记录 A',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'e2222222-2222-4222-8222-222222222222',
    title: '待删除多模态视觉截图记录 B',
    projectDir: sandbox.project1Dir
  });

  batchSetPinned({ sessionIds: [s1.sessionId], pinned: true }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s1.sessionId, s2.sessionId], tags: ['#important', '#vision'] }, sandbox.opts);

  const blockedDel = batchDeleteSessionsWithBackup({ sessionIds: [s1.sessionId, s2.sessionId] }, sandbox.opts);
  assert.equal(blockedDel.ok, false);
  assert.equal(blockedDel.code, 'CONFIRMATION_REQUIRED');
  assert.equal(fs.existsSync(s1.sessionDir), true);

  const delToken = issueBatchConfirmToken({
    action: 'delete',
    sessionIds: [s1.sessionId, s2.sessionId]
  });
  const delRes = batchDeleteSessionsWithBackup({
    sessionIds: [s1.sessionId, s2.sessionId],
    confirmed: true,
    confirmToken: delToken
  }, sandbox.opts);

  assert.equal(delRes.ok, true);
  assert.equal(delRes.count, 2);
  assert.equal(fs.existsSync(s1.sessionDir), false);
  assert.equal(fs.existsSync(s2.sessionDir), false);
  assert.equal(verifyBackupIntegrity(delRes.txId, sandbox.opts).ok, true);

  const undoRes = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.count, 2);
  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);

  for (const seeded of [s1, s2]) {
    const restoredScan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(restoredScan.emptyDirs, seeded.initialManifest.emptyDirs);
    assert.deepEqual(
      restoredScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  const restoredState = getSessionBatchState(sandbox.opts);
  assert.equal(restoredState.sessions[s1.sessionId].pinned, true);
  assert.deepEqual(restoredState.userTags[s1.sessionId], ['important', 'vision']);

  const repeatUndo = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(repeatUndo.ok, false);
  assert.equal(repeatUndo.code, 'TX_ALREADY_UNDONE');
});

test('顶层路由分发器 (dispatchSessionBatchAction / handleSessionBatchAction)、并发互斥锁与 Windows 瞬态锁重试', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  assert.equal(dispatchSessionBatchAction, handleSessionBatchAction);

  const sessions = [];
  for (let i = 1; i <= 6; i += 1) {
    sessions.push(seedMockSession(sandbox, {
      sessionId: `f000000${i}-1111-4111-8111-111111111111`,
      title: `并发路由会话 ${i}`,
      projectDir: sandbox.project1Dir
    }));
  }

  const concurrentResults = await Promise.all(
    sessions.map((s, idx) => dispatchSessionBatchAction({
      action: idx % 2 === 0 ? 'pin' : 'tags',
      sessionIds: [s.sessionId],
      pinned: true,
      tags: [`#worker-${idx + 1}`]
    }, sandbox.opts))
  );
  for (const r of concurrentResults) {
    assert.equal(r.ok, true);
  }

  const finalState = await handleSessionBatchAction('/session-batch-action', { action: 'state' }, sandbox.opts);
  assert.equal(finalState.ok, true);
  for (let idx = 0; idx < sessions.length; idx += 1) {
    const sid = sessions[idx].sessionId;
    if (idx % 2 === 0) {
      assert.equal(finalState.sessions[sid].pinned, true);
    } else {
      assert.deepEqual(finalState.userTags[sid], [`worker-${idx + 1}`]);
    }
  }

  let transientRenameFails = 2;
  const flakyFs = Object.create(fs);
  flakyFs.renameSync = (src, dest) => {
    if (transientRenameFails > 0) {
      transientRenameFails -= 1;
      const err = new Error('Simulated Windows Defender transient EPERM lock');
      err.code = transientRenameFails === 1 ? 'EPERM' : 'EBUSY';
      throw err;
    }
    return fs.renameSync(src, dest);
  };

  const targetSid = sessions[0].sessionId;
  const preview = await dispatchSessionBatchAction({
    action: 'preview',
    targetAction: 'migrate_project',
    sessionIds: [targetSid],
    targetProject: sandbox.project2Dir
  }, sandbox.opts);
  assert.equal(preview.ok, true);

  const migUnderFlakyLock = await dispatchSessionBatchAction({
    action: 'migrate_project',
    sessionIds: [targetSid],
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: preview.confirmToken
  }, { ...sandbox.opts, fs: flakyFs });

  assert.equal(migUnderFlakyLock.ok, true);
  assert.equal(transientRenameFails, 0);
});

test('前端组件静态契约审计：导出挂载契约、mount/start 双暴露、零彩色 Emoji 与纯 transform+opacity GPU 动画', () => {
  assert.ok(globalThis.__AGSessionBatchManager);
  assert.equal(typeof globalThis.__AGSessionBatchManager.createSessionBatchController, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.buildSessionBatchCss, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.mount, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.start, 'function');
  assert.equal(batchUiModule, globalThis.__AGSessionBatchManager);

  const uiSourcePath = path.resolve(__dirname, '../src/renderer/session-batch-manager.js');
  const uiSourceCode = fs.readFileSync(uiSourcePath, 'utf8');
  const emojiRegex = /\p{Extended_Pictographic}/u;
  assert.equal(
    emojiRegex.test(uiSourceCode),
    false,
    'session-batch-manager.js 源码必须保持零彩色 Emoji，全部采用线性 SVG'
  );

  const cssText = batchUiModule.buildSessionBatchCss();
  const transitionMatches = Array.from(cssText.matchAll(/transition\s*:\s*([^;]+);/gi));
  assert.ok(transitionMatches.length >= 6);

  for (const m of transitionMatches) {
    const rawVal = m[1].replace(/!important/gi, '').trim();
    if (rawVal === 'none') continue;
    const strippedParens = rawVal.replace(/\([^)]*\)/g, '');
    const segments = strippedParens.split(',').map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const propName = seg.split(/\s+/)[0].toLowerCase();
      assert.ok(
        propName === 'transform' || propName === 'opacity',
        `发现非纯 GPU transform/opacity 的 CSS transition 属性: "${propName}" in "${rawVal}"`
      );
    }
  }
});

test('前端控制器端到端交互测试：多选切换、Shift 连选、筛选全选/反选、跨项目迁移/删除二次确认与一键撤销横条', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: '90000001-1111-4111-8111-111111111111',
    title: 'UI 会话 1：架构设计',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: '90000002-2222-4222-8222-222222222222',
    title: 'UI 会话 2：状态引擎',
    projectDir: sandbox.project1Dir
  });
  const s3FilteredOut = seedMockSession(sandbox, {
    sessionId: '90000003-3333-4333-8333-333333333333',
    title: 'UI 会话 3：被侧栏状态筛选隐藏',
    projectDir: sandbox.project1Dir
  });
  const s4 = seedMockSession(sandbox, {
    sessionId: '90000004-4444-4444-8444-444444444444',
    title: 'UI 会话 4：沙盒测试集',
    projectDir: sandbox.project1Dir
  });

  const { document: doc, window: win } = createLightweightDomHarness();

  const sidebarWrap = doc.createElement('aside');
  sidebarWrap.setAttribute('data-testid', 'left-sidebar');
  const headerEl = doc.createElement('div');
  headerEl.setAttribute('data-testid', 'conversation-list-header');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');

  const buildRow = (seeded, filteredOut = false) => {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', seeded.sessionId);
    if (filteredOut) {
      row.setAttribute('data-ag-sb-filtered-out', 'true');
    }
    const titleWrap = doc.createElement('div');
    const titleSpan = doc.createElement('span');
    titleSpan.className = 'truncate';
    titleSpan.setAttribute('data-testid', 'conversation-title');
    titleSpan.textContent = seeded.sessionId.slice(0, 8);
    titleWrap.appendChild(titleSpan);
    row.appendChild(titleWrap);
    listEl.appendChild(row);
    return row;
  };

  const row1 = buildRow(s1, false);
  const row2 = buildRow(s2, false);
  const row3 = buildRow(s3FilteredOut, true);
  const row4 = buildRow(s4, false);

  sidebarWrap.appendChild(headerEl);
  sidebarWrap.appendChild(listEl);
  doc.body.appendChild(sidebarWrap);

  const toasts = [];
  const controller = batchUiModule.createSessionBatchController({
    document: doc,
    window: win,
    undoQuickSeconds: 15,
    invokeBatchAction: (payload) => dispatchSessionBatchAction(payload, sandbox.opts),
    onToast: (msg, tone) => toasts.push({ msg, tone })
  });

  assert.equal(typeof controller.mount, 'function');
  assert.equal(typeof controller.start, 'function');
  controller.mount();
  controller.start();
  t.after(() => controller.dispose());

  assert.equal(/\p{Extended_Pictographic}/u.test(doc.body.outerHTML), false);

  const toggleBtn = doc.querySelector('[data-testid="ag-batch-toggle-btn"]');
  assert.ok(toggleBtn);
  toggleBtn.click();
  assert.equal(controller.isSelectionMode(), true);

  const cb1 = row1.querySelector('[data-testid="ag-batch-row-checkbox"]');
  const cb4 = row4.querySelector('[data-testid="ag-batch-row-checkbox"]');
  assert.ok(cb1 && cb4);
  assert.equal(cb1.hidden, false);

  cb1.click();
  cb4.click({ shiftKey: true });
  assert.deepEqual(
    controller.getSelectedIds().sort(),
    [s1.sessionId, s2.sessionId, s4.sessionId].sort()
  );
  assert.equal(controller.getSelectedIds().includes(s3FilteredOut.sessionId), false);

  const dock = doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.ok(dock);
  assert.equal(dock.getAttribute('data-open'), 'true');

  cb1.click();
  doc.querySelector('[data-testid="ag-batch-invert-select"]').click();
  assert.deepEqual(controller.getSelectedIds(), [s1.sessionId]);

  doc.querySelector('[data-testid="ag-batch-select-all"]').click();
  assert.deepEqual(
    controller.getSelectedIds().sort(),
    [s1.sessionId, s2.sessionId, s4.sessionId].sort()
  );

  doc.querySelector('[data-testid="ag-batch-act-tags"]').click();
  const tagInput = doc.querySelector('[data-testid="ag-batch-tag-input"]');
  tagInput.value = '#MigrationReady #BatchUI';
  await controller.executeTagUpdateBatch('add');
  assert.deepEqual(
    getSessionBatchState(sandbox.opts).userTags[s1.sessionId],
    ['migrationready', 'batchui']
  );

  await controller.openConfirmDialog('migrate');
  const confirmModal = doc.querySelector('[data-testid="ag-batch-confirm-dialog"]');
  assert.equal(confirmModal.hidden, false);
  assert.equal(confirmModal.getAttribute('data-open'), 'true');
  assert.ok(doc.querySelector('[data-testid="ag-batch-impact-sessions"]').textContent.includes('3'));
  assert.ok(doc.querySelector('[data-testid="ag-batch-impact-backup"]').textContent.includes('session_batch_backups'));

  const targetInput = doc.querySelector('[data-testid="ag-batch-migrate-target-input"]');
  targetInput.value = sandbox.project2Dir;
  const migSubmitRes = await controller.submitConfirmedAction();
  assert.equal(migSubmitRes.ok, true);

  const proj2Uri = batchEngine.normalizeProjectBinding(sandbox.project2Dir).projectUri;
  assert.equal(getSessionBatchState(sandbox.opts).workspaceMap[s1.sessionId].projectUri, proj2Uri);

  controller.selectSession(s1.sessionId);
  controller.selectSession(s2.sessionId);
  await controller.openConfirmDialog('delete');
  const delSubmitRes = await controller.submitConfirmedAction();
  assert.equal(delSubmitRes.ok, true);
  assert.equal(fs.existsSync(s1.sessionDir), false);
  assert.equal(fs.existsSync(s2.sessionDir), false);
  assert.equal(row1.hidden, true);
  assert.equal(row2.hidden, true);

  const undoBanner = doc.querySelector('[data-testid="ag-batch-undo-banner"]');
  assert.ok(undoBanner);
  assert.equal(undoBanner.getAttribute('data-open'), 'true');
  const undoBtn = doc.querySelector('[data-testid="ag-batch-undo-btn"]');
  assert.ok(undoBtn.textContent.includes('15s'));

  const undoRes = await controller.triggerUndo();
  assert.equal(undoRes.ok, true);
  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);
  assert.equal(row1.hidden, false);
  assert.equal(row2.hidden, false);

  const restoredImg1 = computeFileSha256Sync(s1.imgPath);
  const origImg1 = s1.initialManifest.files.find((f) => f.relPath === '.user_uploaded/img.png');
  assert.equal(restoredImg1.sha256, origImg1.sha256);
  assert.equal(row3.getAttribute('data-ag-sb-filtered-out'), 'true');
  assert.ok(toasts.length >= 3);
});

test('跨窗口多会话交接简报生成器 (buildBatchHandoffBrief & actHandoff)：只读解析多轮会话、提取重点文件与前端一键复制剪贴板', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'h1111111-1111-4111-8111-111111111111',
    title: '重构会话批量引擎与交接简报',
    projectDir: sandbox.project1Dir,
    assistantReply: '已在 `lib/meter-session-batch.js` 完成只读流式解析，详情见 [check-locales.js](file:///D:/Repo/scripts/check-locales.js#L150-L180)。'
  });

  const s2 = seedMockSession(sandbox, {
    sessionId: 'h2222222-2222-4222-8222-222222222222',
    title: '初步排查多语言词典同步缺口',
    projectDir: sandbox.project2Dir
  });
  const multiTurnLines = [
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 0,
      created_at: '2026-12-24T08:10:00.000Z',
      content: '<USER_REQUEST>\n第一轮目标：排查 `src/renderer/locales/ja.json` 与 `scripts/check-locales.js` 的缺失键\n</USER_REQUEST>'
    }),
    JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-24T08:10:08.000Z',
      model: 'Gemini Carbon (High)',
      content: '第一轮回复：已定位到 2 个未注册命名空间。',
      tool_calls: [{ name: 'read_file', args: { Path: 'src/renderer/command-palette-and-nav.js' } }]
    }),
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 2,
      created_at: '2026-12-24T08:15:00.000Z',
      content: '<USER_REQUEST>\n最后一轮推进：补齐 18 语翻译并校验 `tests/meter-20-languages.test.js` 全绿\n</USER_REQUEST>'
    }),
    JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 3,
      created_at: '2026-12-24T08:15:12.000Z',
      model: 'Gemini Carbon (High)',
      content: '最终结论：21 语词典同步完毕，所有占位符与非拉丁字符占比均达标，详见 `src/renderer/session-batch-manager.js`。'
    })
  ];
  fs.writeFileSync(s2.transcriptPath, `${multiTurnLines.join('\n')}\n`, 'utf8');

  batchUpdateTags({ sessionIds: [s1.sessionId], tags: ['#handoff', '#r2'] }, sandbox.opts);
  batchSetStatus({ sessionIds: [s2.sessionId], status: 'in_review' }, sandbox.opts);

  const beforeS1Scan = scanDirectoryManifestSync(s1.sessionDir);
  const beforeS2Scan = scanDirectoryManifestSync(s2.sessionDir);

  const briefRes = await buildBatchHandoffBrief({
    sessionIds: [s1.sessionId, s2.sessionId]
  }, sandbox.opts);

  assert.equal(briefRes.ok, true);
  assert.equal(briefRes.sessionCount, 2);
  assert.equal(briefRes.sessions.length, 2);
  assert.ok(typeof briefRes.markdown === 'string' && briefRes.markdown.length > 180);

  const rec1 = briefRes.sessions[0];
  const rec2 = briefRes.sessions[1];
  assert.equal(rec1.sessionId, s1.sessionId);
  assert.ok(rec1.workspacePath.includes('project-alpha'));
  assert.ok(rec1.mentionedFiles.includes('lib/meter-session-batch.js'));
  assert.ok(rec1.mentionedFiles.some((f) => f.endsWith('scripts/check-locales.js')));

  assert.equal(rec2.sessionId, s2.sessionId);
  assert.ok(rec2.workspacePath.includes('project-beta'));
  assert.equal(rec2.totalTurns, 2);
  assert.equal(rec2.hasDistinctLatestPrompt, true);
  assert.ok(rec2.firstUserPrompt.includes('第一轮目标'));
  assert.ok(rec2.latestUserPrompt.includes('最后一轮推进'));
  assert.ok(rec2.latestAssistantSummary.includes('最终结论：21 语词典同步完毕'));
  assert.ok(rec2.mentionedFiles.includes('src/renderer/locales/ja.json'));
  assert.ok(rec2.mentionedFiles.includes('src/renderer/command-palette-and-nav.js'));
  assert.ok(rec2.mentionedFiles.includes('src/renderer/session-batch-manager.js'));

  assert.ok(briefRes.markdown.includes('# 跨窗口会话交接简报'));
  assert.ok(briefRes.markdown.includes(s1.sessionId));
  assert.ok(briefRes.markdown.includes(s2.sessionId));
  assert.ok(briefRes.markdown.includes('初始目标提问'));
  assert.ok(briefRes.markdown.includes('最新推进提问'));
  assert.ok(briefRes.markdown.includes('最近核心结论'));
  assert.ok(briefRes.markdown.includes('重点文件路径'));
  assert.ok(briefRes.markdown.includes('#handoff'));

  assert.deepEqual(scanDirectoryManifestSync(s1.sessionDir).files, beforeS1Scan.files);
  assert.deepEqual(scanDirectoryManifestSync(s2.sessionDir).files, beforeS2Scan.files);

  const { document: doc, window: win } = createLightweightDomHarness();
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  for (const seeded of [s1, s2]) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', seeded.sessionId);
    const span = doc.createElement('span');
    span.className = 'truncate';
    span.textContent = seeded.sessionId.slice(0, 8);
    row.appendChild(span);
    listEl.appendChild(row);
  }
  doc.body.appendChild(listEl);

  const clipboardWrites = [];
  const toasts = [];
  const controller = batchUiModule.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    invokeBatchAction: (payload) => dispatchSessionBatchAction(payload, sandbox.opts),
    writeClipboard: async (txt) => {
      clipboardWrites.push(txt);
      return true;
    },
    onToast: (msg, tone) => toasts.push({ msg, tone })
  });
  controller.mount();
  t.after(() => controller.dispose());

  controller.selectAllVisible();
  const handoffBtn = doc.querySelector('[data-testid="ag-batch-act-handoff"]');
  assert.ok(handoffBtn, '批量操作动作坞必须渲染 actHandoff 按钮');
  assert.ok(handoffBtn.innerHTML.includes('<svg'), 'actHandoff 必须使用纯线性 SVG 图标');
  assert.equal(/\p{Extended_Pictographic}/u.test(handoffBtn.outerHTML), false, '严禁含有彩色 Emoji');
  assert.ok(handoffBtn.textContent.includes('交接简报'));

  controller.setLang('en');
  assert.ok(handoffBtn.textContent.includes('Handoff brief'));
  controller.setLang('zh-TW');
  assert.ok(handoffBtn.textContent.includes('交接簡報'));
  controller.setLang('zh-CN');

  handoffBtn.click();
  for (let i = 0; i < 50 && clipboardWrites.length === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert.equal(clipboardWrites.length, 1);
  assert.equal(clipboardWrites[0], controller.getLastHandoffBrief()?.markdown);
  assert.ok(clipboardWrites[0].includes('最终结论：21 语词典同步完毕'));
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].tone, 'ok');
  assert.ok(toasts[0].msg.includes('2'));
  assert.ok(toasts[0].msg.includes('交接简报'));
});

test('批量修改会话状态双轨闭环：同步写入 session_status_v1.json、支持清除状态与逐会话精准一键撤销', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'c1111111-1111-4111-8111-111111111111',
    title: '会话 A：原本进行中',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'c2222222-2222-4222-8222-222222222222',
    title: '会话 B：原本无状态',
    projectDir: sandbox.project1Dir
  });
  const s3 = seedMockSession(sandbox, {
    sessionId: 'c3333333-3333-4333-8333-333333333333',
    title: '会话 C：原本已阻塞',
    projectDir: sandbox.project1Dir
  });
  const sUntouched = 'c4444444-4444-4444-8444-444444444444';

  const statusStorePath = path.join(sandbox.appDataDir, 'session_status_v1.json');
  fs.writeFileSync(statusStorePath, JSON.stringify({
    version: '1.0.0',
    updatedAt: '2026-12-24T00:00:00.000Z',
    entries: {
      [s1.sessionId]: { status: 'in_progress', updatedAt: 1700000001000, source: 'manual' },
      [s3.sessionId]: { status: 'blocked', updatedAt: 1700000002000, source: 'manual' },
      [sUntouched]: { status: 'todo', updatedAt: 1700000003000, source: 'manual' }
    }
  }, null, 2), 'utf8');

  const dualOpts = { ...sandbox.opts, statusStorePath };

  const setRes = batchSetStatus({
    sessionIds: [s1.sessionId, s2.sessionId, s3.sessionId],
    status: 'completed'
  }, dualOpts);
  assert.equal(setRes.ok, true);
  assert.equal(setRes.status, 'completed');
  assert.equal(setRes.statusStorePath, statusStorePath);
  assert.deepEqual(setRes.prevStatuses, {
    [s1.sessionId]: 'in_progress',
    [s2.sessionId]: null,
    [s3.sessionId]: 'blocked'
  });

  const storeAfterSet = JSON.parse(fs.readFileSync(statusStorePath, 'utf8'));
  assert.equal(storeAfterSet.entries[s1.sessionId].status, 'completed');
  assert.equal(storeAfterSet.entries[s2.sessionId].status, 'completed');
  assert.equal(storeAfterSet.entries[s3.sessionId].status, 'completed');
  assert.equal(storeAfterSet.entries[sUntouched].status, 'todo', '未选中的会话状态必须完全保留');

  const undoRes = undoBatchTransaction(setRes.txId, dualOpts);
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.action, 'set_status');
  assert.deepEqual(undoRes.restoredStatuses, {
    [s1.sessionId]: 'in_progress',
    [s2.sessionId]: null,
    [s3.sessionId]: 'blocked'
  });

  const storeAfterUndo = JSON.parse(fs.readFileSync(statusStorePath, 'utf8'));
  assert.equal(storeAfterUndo.entries[s1.sessionId].status, 'in_progress');
  assert.equal(storeAfterUndo.entries[s2.sessionId], undefined, '原本无状态的会话撤销后应从 session_status_v1.json 移除');
  assert.equal(storeAfterUndo.entries[s3.sessionId].status, 'blocked');
  assert.equal(storeAfterUndo.entries[sUntouched].status, 'todo');

  const clearRes = batchSetStatus({
    sessionIds: [s1.sessionId, s3.sessionId],
    status: null
  }, dualOpts);
  assert.equal(clearRes.ok, true);
  assert.equal(clearRes.status, null);
  const storeAfterClear = JSON.parse(fs.readFileSync(statusStorePath, 'utf8'));
  assert.equal(storeAfterClear.entries[s1.sessionId], undefined);
  assert.equal(storeAfterClear.entries[s3.sessionId], undefined);
  assert.equal(storeAfterClear.entries[sUntouched].status, 'todo');

  const undoClearRes = undoBatchTransaction(clearRes.txId, dualOpts);
  assert.equal(undoClearRes.ok, true);
  assert.deepEqual(undoClearRes.restoredStatuses, {
    [s1.sessionId]: 'in_progress',
    [s3.sessionId]: 'blocked'
  });
  const storeAfterUndoClear = JSON.parse(fs.readFileSync(statusStorePath, 'utf8'));
  assert.equal(storeAfterUndoClear.entries[s1.sessionId].status, 'in_progress');
  assert.equal(storeAfterUndoClear.entries[s3.sessionId].status, 'blocked');

  const escapedRes = await dispatchSessionBatchAction({
    action: 'set_status',
    sessionIds: [s1.sessionId],
    status: 'shipped',
    statusStorePath: path.join(os.homedir(), '.gemini', 'antigravity', 'session_status_v1.json')
  }, sandbox.opts);
  assert.equal(escapedRes.ok, false);
  assert.equal(escapedRes.code, 'SANDBOX_VIOLATION');

  const { document: doc, window: win } = createLightweightDomHarness();
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  for (const seeded of [s1, s2, s3]) {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', seeded.sessionId);
    const span = doc.createElement('span');
    span.className = 'truncate';
    span.textContent = seeded.sessionId.slice(0, 8);
    row.appendChild(span);
    listEl.appendChild(row);
  }
  doc.body.appendChild(listEl);

  const liveStatusMap = new Map([
    [s1.sessionId, 'in_progress'],
    [s3.sessionId, 'blocked']
  ]);
  const appliedEvents = [];
  const toasts = [];
  const controller = batchUiModule.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    undoQuickSeconds: 15,
    getSessionStatus: (sid) => liveStatusMap.get(sid) || null,
    onBatchStatusApplied: (detail) => {
      appliedEvents.push(detail);
      for (const [sid, st] of Object.entries(detail.statusBySession || {})) {
        if (st) liveStatusMap.set(sid, st);
        else liveStatusMap.delete(sid);
      }
    },
    onToast: (msg, tone) => toasts.push({ msg, tone }),
    invokeBatchAction: (payload) => dispatchSessionBatchAction(payload, dualOpts)
  });
  controller.mount();
  t.after(() => controller.dispose());

  controller.selectAllVisible();
  const statusBtn = doc.querySelector('[data-testid="ag-batch-act-status"]');
  assert.ok(statusBtn, '动作坞必须提供批量修改状态按钮');
  assert.equal(/\p{Extended_Pictographic}/u.test(statusBtn.outerHTML), false);

  statusBtn.click();
  const statusPanel = doc.querySelector('[data-testid="ag-batch-status-panel"]');
  assert.ok(statusPanel);
  assert.equal(statusPanel.hidden, false);
  for (const st of VALID_SESSION_STATUSES) {
    assert.ok(doc.querySelector(`[data-testid="ag-batch-status-${st}"]`), `状态面板应包含 ${st} 按钮`);
  }
  assert.ok(doc.querySelector('[data-testid="ag-batch-status-clear"]'), '状态面板应包含清除状态按钮');
  assert.equal(/\p{Extended_Pictographic}/u.test(statusPanel.outerHTML), false);

  doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: doc.body, preventDefault() {} });
  assert.equal(statusPanel.hidden, true);
  assert.equal(controller.isSelectionMode(), true);

  statusBtn.click();
  const resUiSet = await controller.executeStatusUpdateBatch('shipped');
  assert.equal(resUiSet.ok, true);
  assert.equal(liveStatusMap.get(s1.sessionId), 'shipped');
  assert.equal(liveStatusMap.get(s2.sessionId), 'shipped');
  assert.equal(liveStatusMap.get(s3.sessionId), 'shipped');
  assert.equal(appliedEvents.length, 1);
  assert.equal(appliedEvents[0].action, 'set_status');
  assert.equal(statusPanel.hidden, true);
  assert.ok(toasts.some((item) => item.tone === 'ok' && item.msg.includes('3')));

  const uiUndoRes = await controller.triggerUndo();
  assert.equal(uiUndoRes.ok, true);
  assert.equal(appliedEvents.length, 2);
  assert.equal(appliedEvents[1].action, 'undo_status');
  assert.equal(liveStatusMap.get(s1.sessionId), 'in_progress');
  assert.equal(liveStatusMap.has(s2.sessionId), false);
  assert.equal(liveStatusMap.get(s3.sessionId), 'blocked');
});

test('批量状态撤销元数据保真：保留 auto source 与原始 updatedAt、忽略空时间戳、遵守 syncStatusStore:false 与防并发双击重入', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const sAuto = seedMockSession(sandbox, {
    sessionId: 'd1111111-1111-4111-8111-111111111111',
    title: '自动进行中会话',
    projectDir: sandbox.project1Dir
  });
  const sManual = seedMockSession(sandbox, {
    sessionId: 'd2222222-2222-4222-8222-222222222222',
    title: '手动历史时间戳会话',
    projectDir: sandbox.project1Dir
  });

  const statusStorePath = path.join(sandbox.appDataDir, 'session_status_v1.json');
  const origAutoTs = 1700001234000;
  const origManualTs = 1700005678000;
  fs.writeFileSync(statusStorePath, JSON.stringify({
    version: '1.0.0',
    updatedAt: '2026-12-24T00:00:00.000Z',
    entries: {
      [sAuto.sessionId]: { status: 'in_progress', updatedAt: origAutoTs, source: 'auto' },
      [sManual.sessionId]: { status: 'todo', updatedAt: origManualTs, source: 'manual' }
    }
  }, null, 2), 'utf8');

  const dualOpts = { ...sandbox.opts, statusStorePath };

  const setRes = batchSetStatus({
    sessionIds: [sAuto.sessionId, sManual.sessionId],
    status: 'completed',
    prevStatuses: {
      [sAuto.sessionId]: { status: 'in_progress', updatedAt: origAutoTs, source: 'auto' },
      [sManual.sessionId]: { status: 'todo', updatedAt: null, source: 'manual' }
    }
  }, dualOpts);
  assert.equal(setRes.ok, true);
  assert.equal(setRes.statusEntriesBySession[sAuto.sessionId].status, 'completed');
  assert.equal(setRes.statusEntriesBySession[sAuto.sessionId].source, 'manual');

  const setRes2 = batchSetStatus({
    sessionIds: [sAuto.sessionId],
    status: 'blocked'
  }, dualOpts);
  const diskBeforeSkipUndo = fs.readFileSync(statusStorePath, 'utf8');
  const undoSkippedRes = undoBatchTransaction(setRes2.txId, { ...sandbox.opts, syncStatusStore: false });
  assert.equal(undoSkippedRes.ok, true);
  assert.equal(undoSkippedRes.statusStorePath, undefined);
  assert.equal(fs.readFileSync(statusStorePath, 'utf8'), diskBeforeSkipUndo, 'syncStatusStore:false 时撤销不得触碰磁盘 session_status_v1.json');

  const undoRes = undoBatchTransaction(setRes.txId, dualOpts);
  assert.equal(undoRes.ok, true);
  assert.deepEqual(undoRes.restoredStatusEntries[sAuto.sessionId], {
    status: 'in_progress',
    updatedAt: origAutoTs,
    source: 'auto'
  });
  assert.deepEqual(undoRes.restoredStatusEntries[sManual.sessionId], {
    status: 'todo',
    updatedAt: origManualTs,
    source: 'manual'
  });
  const diskAfterUndo = JSON.parse(fs.readFileSync(statusStorePath, 'utf8'));
  assert.equal(diskAfterUndo.entries[sAuto.sessionId].source, 'auto');
  assert.equal(diskAfterUndo.entries[sAuto.sessionId].updatedAt, origAutoTs);
  assert.equal(diskAfterUndo.entries[sManual.sessionId].updatedAt, origManualTs);

  const setFromColdFrontend = batchSetStatus({
    sessionIds: [sAuto.sessionId],
    status: 'shipped',
    prevStatuses: { [sAuto.sessionId]: null }
  }, dualOpts);
  assert.equal(setFromColdFrontend.ok, true);
  assert.equal(setFromColdFrontend.prevStatuses[sAuto.sessionId], 'in_progress', '磁盘存在权威状态时不得被未水合前端的 null 抹零');
  const undoColdRes = undoBatchTransaction(setFromColdFrontend.txId, dualOpts);
  assert.equal(undoColdRes.ok, true);
  assert.deepEqual(undoColdRes.restoredStatusEntries[sAuto.sessionId], {
    status: 'in_progress',
    updatedAt: origAutoTs,
    source: 'auto'
  });

  const { document: doc, window: win } = createLightweightDomHarness();
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', sAuto.sessionId);
  listEl.appendChild(row);
  doc.body.appendChild(listEl);

  let releaseFirst = null;
  let callCount = 0;
  const controller = batchUiModule.createSessionBatchController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getSessionStatus: () => ({ status: 'in_progress', updatedAt: origAutoTs, source: 'auto' }),
    invokeBatchAction: async (payload) => {
      if (payload.action === 'set_status') {
        callCount += 1;
        await new Promise((resolve) => { releaseFirst = resolve; });
        return { ok: true, txId: 'tx_serial_1', status: payload.status, statusBySession: { [sAuto.sessionId]: payload.status } };
      }
      return { ok: true, transactions: [] };
    }
  });
  controller.mount();
  t.after(() => controller.dispose());
  controller.selectAllVisible();

  const p1 = controller.executeStatusUpdateBatch('completed');
  const p2 = controller.executeStatusUpdateBatch('shipped');
  assert.equal(await p2, null, '并发二次点击状态按钮必须被防重入锁拦截');
  assert.equal(callCount, 1);
  releaseFirst();
  const r1 = await p1;
  assert.equal(r1.ok, true);
});

test('Issue C: resolveSessionStatusStorePath 与 meter-collector getSessionStatusStorePath 路径对齐且保持沙盒严格隔离', (t) => {
  const { execFileSync } = require('node:child_process');
  const collector = require('../lib/meter-collector');
  const {
    resolveDefaultSessionStatusStoreDir,
    resolveSessionStatusStorePath,
    SESSION_STATUS_STORE_FILENAME
  } = batchEngine;

  assert.equal(SESSION_STATUS_STORE_FILENAME, 'session_status_v1.json');

  const sandbox = createIsolatedBatchSandbox(t);
  assert.equal(resolveSessionStatusStorePath(sandbox.opts), null, '测试态未显式配置状态存储路径时必须返回 null');
  assert.equal(
    resolveSessionStatusStorePath({ ...sandbox.opts, statusStorePath: path.join(sandbox.appDataDir, 'session_status_v1.json'), syncStatusStore: false }),
    null,
    'syncStatusStore:false 必须显式跳过状态存储同步'
  );

  const expectedDirPath = path.resolve(collector.getSessionStatusStorePath(sandbox.appDataDir));
  assert.equal(resolveSessionStatusStorePath({ ...sandbox.opts, statusStoreDir: sandbox.appDataDir }), expectedDirPath);
  const planJsonPath = path.join(sandbox.appDataDir, 'custom_plan_v1.json');
  assert.equal(
    resolveSessionStatusStorePath({ ...sandbox.opts, statusStoreDir: planJsonPath }),
    path.resolve(collector.getSessionStatusStorePath(planJsonPath)),
    'statusStoreDir 传入 .json 文件路径时应取其目录，与 getSessionStatusStorePath 保持一致'
  );
  assert.equal(
    resolveSessionStatusStorePath({ ...sandbox.opts, agDir: sandbox.appDataDir, syncStatusStore: true }),
    expectedDirPath
  );
  assert.equal(
    resolveSessionStatusStorePath({ ...sandbox.opts, agDir: '   ', syncStatusStore: true }),
    expectedDirPath,
    '空白 agDir 应继续回退至后续有效沙盒目录而非静默返回 null'
  );

  assert.throws(
    () => resolveSessionStatusStorePath({ ...sandbox.opts, statusStoreDir: path.join(os.homedir(), '.gemini', 'antigravity') }),
    (err) => err && err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => resolveSessionStatusStorePath({ ...sandbox.opts, statusStoreDir: path.parse(sandbox.rootDir).root }),
    (err) => err && err.code === 'UNSAFE_ROOT_DIRECTORY'
  );

  const customAg = path.join(sandbox.rootDir, 'custom-ag');
  const fakeHome = path.join(sandbox.rootDir, 'fake-home');
  assert.equal(
    path.resolve(path.join(resolveDefaultSessionStatusStoreDir({ AG_DIR: customAg }, () => fakeHome), SESSION_STATUS_STORE_FILENAME)),
    path.resolve(path.join(customAg, 'session_status_v1.json'))
  );
  assert.equal(
    path.resolve(path.join(resolveDefaultSessionStatusStoreDir({ USERPROFILE: fakeHome }, () => path.join(sandbox.rootDir, 'ignored')), SESSION_STATUS_STORE_FILENAME)),
    path.resolve(path.join(fakeHome, '.gemini', 'antigravity', 'session_status_v1.json'))
  );
  assert.equal(
    path.resolve(path.join(resolveDefaultSessionStatusStoreDir({ USERPROFILE: '   ' }, () => fakeHome), SESSION_STATUS_STORE_FILENAME)),
    path.resolve(path.join(fakeHome, '.gemini', 'antigravity', 'session_status_v1.json'))
  );

  const repoRoot = path.resolve(__dirname, '..');
  const probeScript = [
    "const path = require('node:path');",
    "const batch = require('./lib/meter-session-batch');",
    "const collector = require('./lib/meter-collector');",
    "const a = batch.resolveSessionStatusStorePath({});",
    "const b = path.resolve(collector.getSessionStatusStorePath());",
    "if (a !== b) { console.error('MISMATCH:', a, '!==', b); process.exit(2); }",
    "console.log(JSON.stringify({ resolved: a }));"
  ].join(' ');

  const baseEnv = { ...process.env };
  delete baseEnv.NODE_TEST_CONTEXT;
  delete baseEnv.AG_METER_TEST_MODE;

  const envWithAgDir = { ...baseEnv, AG_DIR: customAg };
  const outAg = JSON.parse(execFileSync(process.execPath, ['-e', probeScript], { cwd: repoRoot, env: envWithAgDir, encoding: 'utf8' }));
  assert.equal(outAg.resolved, path.resolve(path.join(customAg, 'session_status_v1.json')));

  const dotJsonAgDir = path.join(sandbox.rootDir, 'profile.json');
  const envWithDotJsonAgDir = { ...baseEnv, AG_DIR: dotJsonAgDir };
  const outDotJsonAg = JSON.parse(execFileSync(process.execPath, ['-e', probeScript], { cwd: repoRoot, env: envWithDotJsonAgDir, encoding: 'utf8' }));
  assert.equal(outDotJsonAg.resolved, path.resolve(path.join(dotJsonAgDir, 'session_status_v1.json')));

  const envWithUserProfile = { ...baseEnv, USERPROFILE: fakeHome };
  delete envWithUserProfile.AG_DIR;
  const outProfile = JSON.parse(execFileSync(process.execPath, ['-e', probeScript], { cwd: repoRoot, env: envWithUserProfile, encoding: 'utf8' }));
  assert.equal(outProfile.resolved, path.resolve(path.join(fakeHome, '.gemini', 'antigravity', 'session_status_v1.json')));

  const envHomedirFallback = { ...baseEnv };
  delete envHomedirFallback.AG_DIR;
  delete envHomedirFallback.USERPROFILE;
  const outFallback = JSON.parse(execFileSync(process.execPath, ['-e', probeScript], { cwd: repoRoot, env: envHomedirFallback, encoding: 'utf8' }));
  assert.ok(outFallback.resolved.endsWith(path.join('.gemini', 'antigravity', 'session_status_v1.json')));
});

test('批量影响预览异步元数据遍历：零文件内容读取、忽略原子临时文件、拦截符号链接与自定义同步 fs 回退', async (t) => {
  const sandbox = createIsolatedBatchSandbox(t);
  const s1 = seedMockSession(sandbox, {
    sessionId: 'f1111111-1111-4111-8111-111111111111',
    title: '异步预览测试会话一',
    projectDir: sandbox.project1Dir
  });
  const s2 = seedMockSession(sandbox, {
    sessionId: 'f2222222-2222-4222-8222-222222222222',
    title: '异步预览测试会话二',
    projectDir: sandbox.project1Dir
  });
  const missingSid = 'f3333333-3333-4333-8333-333333333333';

  fs.writeFileSync(path.join(s1.sessionDir, '.workspace.json.deadbeef.tmp'), 'temporary-data-ignored', 'utf8');
  fs.writeFileSync(path.join(s2.sessionDir, '.system_generated', '.transcript.jsonl.0123abcd.tmp'), Buffer.alloc(4096, 0xaa));

  const manifest1 = scanDirectoryManifestSync(s1.sessionDir, fs, { ignoreAtomicTmp: true });
  const manifest2 = scanDirectoryManifestSync(s2.sessionDir, fs, { ignoreAtomicTmp: true });
  const expectedFiles = manifest1.fileCount + manifest2.fileCount;
  const expectedBytes = manifest1.totalBytes + manifest2.totalBytes;

  let syncReadCalls = 0;
  let asyncReadCalls = 0;
  let asyncLstatCalls = 0;
  let asyncReaddirCalls = 0;
  const spyFs = Object.create(fs);
  spyFs.openSync = (...args) => {
    syncReadCalls += 1;
    return fs.openSync(...args);
  };
  spyFs.readSync = (...args) => {
    syncReadCalls += 1;
    return fs.readSync(...args);
  };
  spyFs.readFileSync = (...args) => {
    syncReadCalls += 1;
    return fs.readFileSync(...args);
  };
  Object.defineProperty(spyFs, 'promises', {
    configurable: true,
    value: {
      ...fs.promises,
      lstat: async (...args) => {
        asyncLstatCalls += 1;
        return fs.promises.lstat(...args);
      },
      readdir: async (...args) => {
        asyncReaddirCalls += 1;
        return fs.promises.readdir(...args);
      },
      open: async (...args) => {
        asyncReadCalls += 1;
        return fs.promises.open(...args);
      },
      readFile: async (...args) => {
        asyncReadCalls += 1;
        return fs.promises.readFile(...args);
      }
    }
  });

  const sessionIds = [s1.sessionId, s2.sessionId, missingSid];
  const syncPreview = previewBatchImpact({
    action: 'migrate_project',
    sessionIds,
    targetProject: sandbox.project2Dir
  }, { ...sandbox.opts, fs: spyFs });

  assert.equal(syncPreview.ok, true);
  assert.equal(syncPreview.sessionCount, 3);
  assert.equal(syncPreview.existingDiskSessions, 2);
  assert.equal(syncPreview.totalFiles, expectedFiles);
  assert.equal(syncPreview.totalBytes, expectedBytes);
  assert.equal(syncReadCalls, 0, '同步 previewBatchImpact 不得调用 openSync / readSync / readFileSync');

  for (const routeAction of ['preview', 'preview_impact', 'impact']) {
    const asyncPreview = await dispatchSessionBatchAction({
      action: routeAction,
      targetAction: 'migrate_project',
      sessionIds,
      targetProject: sandbox.project2Dir
    }, { ...sandbox.opts, fs: spyFs });

    assert.deepEqual(asyncPreview, syncPreview, `action=${routeAction} 返回契约必须与同步 previewBatchImpact 完全一致`);
  }

  assert.equal(syncReadCalls, 0, '异步 preview 不得调用 openSync / readSync / readFileSync');
  assert.equal(asyncReadCalls, 0, '异步 preview 不得调用 fs.promises.open / fs.promises.readFile');
  assert.ok(asyncLstatCalls > 0, '异步 preview 必须使用 fs.promises.lstat');
  assert.ok(asyncReaddirCalls > 0, '异步 preview 必须使用 fs.promises.readdir');

  const syncOnlyFs = {
    existsSync: fs.existsSync.bind(fs),
    lstatSync: fs.lstatSync.bind(fs),
    readdirSync: fs.readdirSync.bind(fs),
    realpathSync: fs.realpathSync.bind(fs)
  };
  const fallbackPreview = await previewBatchImpactAsync({
    action: 'migrate_project',
    sessionIds,
    targetProject: sandbox.project2Dir
  }, { ...sandbox.opts, fs: syncOnlyFs });
  assert.deepEqual(fallbackPreview, syncPreview, '缺少 fs.promises 的自定义 fs 应安全回退并返回一致结果');

  const externalTarget = path.join(sandbox.rootDir, 'outside-secret.txt');
  fs.writeFileSync(externalTarget, 'secret', 'utf8');
  const childSymlink = path.join(s1.sessionDir, 'linked-artifact.txt');
  let createdRealChildFileSymlink = false;
  try {
    fs.symlinkSync(externalTarget, childSymlink);
    createdRealChildFileSymlink = true;
  } catch (err) {
    if (!err || (err.code !== 'EPERM' && err.code !== 'ENOSYS')) throw err;
    fs.symlinkSync(sandbox.project2Dir, childSymlink, 'junction');
  }

  const childSymlinkRes = await dispatchSessionBatchAction({
    action: 'preview',
    sessionIds: [s1.sessionId]
  }, sandbox.opts);
  assert.equal(childSymlinkRes.ok, false);
  assert.equal(childSymlinkRes.code, 'SYMLINK_BLOCKED');
  if (createdRealChildFileSymlink) {
    fs.unlinkSync(childSymlink);
  } else {
    fs.rmSync(childSymlink, { recursive: true, force: true });
    fs.writeFileSync(childSymlink, 'placeholder-for-mock-file-symlink', 'utf8');
    const mockFileSymlinkFs = Object.create(fs);
    Object.defineProperty(mockFileSymlinkFs, 'promises', {
      configurable: true,
      value: {
        ...fs.promises,
        lstat: async (targetPath, ...rest) => {
          const st = await fs.promises.lstat(targetPath, ...rest);
          if (path.resolve(String(targetPath)) === path.resolve(childSymlink)) {
            return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
              isSymbolicLink: () => true
            });
          }
          return st;
        }
      }
    });
    const mockChildFileSymlinkRes = await dispatchSessionBatchAction({
      action: 'preview',
      sessionIds: [s1.sessionId]
    }, { ...sandbox.opts, fs: mockFileSymlinkFs });
    assert.equal(mockChildFileSymlinkRes.ok, false);
    assert.equal(mockChildFileSymlinkRes.code, 'SYMLINK_BLOCKED');
    fs.unlinkSync(childSymlink);
  }

  const symlinkSid = 'f4444444-4444-4444-8444-444444444444';
  const symlinkSessionDir = path.join(sandbox.appDataDir, 'brain', symlinkSid);
  try {
    fs.symlinkSync(sandbox.project1Dir, symlinkSessionDir, 'dir');
  } catch (err) {
    if (!err || (err.code !== 'EPERM' && err.code !== 'ENOSYS')) throw err;
    fs.symlinkSync(sandbox.project1Dir, symlinkSessionDir, 'junction');
  }

  const rootSymlinkRes = await dispatchSessionBatchAction({
    action: 'preview',
    sessionIds: [symlinkSid]
  }, sandbox.opts);
  assert.equal(rootSymlinkRes.ok, false);
  assert.equal(rootSymlinkRes.code, 'SYMLINK_BLOCKED');

  const fileSid = 'f5555555-5555-4555-8555-555555555555';
  fs.writeFileSync(path.join(sandbox.appDataDir, 'brain', fileSid), 'not-a-dir', 'utf8');

  const notDirRes = await dispatchSessionBatchAction({
    action: 'preview',
    sessionIds: [fileSid]
  }, sandbox.opts);
  assert.equal(notDirRes.ok, false);
  assert.equal(notDirRes.code, 'NOT_A_DIRECTORY');
});
