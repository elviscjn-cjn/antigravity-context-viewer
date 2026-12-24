'use strict';
/**
 * 全能型会话批量操作体系与跨项目批量会话迁移全链路沙盒单测
 *
 * 安全铁律保证：
 * 100% 在 os.tmpdir() 创建的物理隔离临时沙盒目录内构造模拟会话数据并执行测试，
 * 严禁读取、修改、删除或迁移宿主机真实用户的任何会话目录。
 */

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

/**
 * 在 os.tmpdir() 内创建完全隔离的测试沙盒环境，并在测试结束时自动彻底清理。
 */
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

/**
 * 生成合法的模拟 PNG 二进制字节（带确定性随机载荷以严格检验字节级 SHA-256 保真度）。
 */
function buildMockPngBuffer(seedText) {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const deterministicPayload = crypto.createHash('sha512').update(seedText, 'utf8').digest();
  const extraBlock = Buffer.alloc(4096);
  for (let i = 0; i < extraBlock.length; i += 1) {
    extraBlock[i] = (deterministicPayload[i % deterministicPayload.length] + (i & 0xff)) & 0xff;
  }
  return Buffer.concat([pngHeader, deterministicPayload, extraBlock]);
}

/**
 * 在隔离沙盒内构造含 transcript.jsonl、.user_uploaded/img.png、artifact.md、空子目录与 workspace.json 的完整模拟会话。
 */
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

/**
 * 零外部依赖的轻量级 DOM 桩，完整支持选择器查询、属性/数据集、事件监听与节点增删，用于实测前端批量交互控制器。
 */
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
      // 简易解析内联 <span data-role="...">text</span> 与 <svg ...> 子元素供控制器查询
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

    // 检查所有属性选择器 [attr], [attr="val"], [attr*="sub"]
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

  // 1. 未显式传入隔离目录时直接拦截
  assert.throws(
    () => resolveBatchStateDir({ enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => resolveBatchAppDataDirs({ enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );

  // 2. 传入磁盘根目录直接拦截
  const rootDrive = path.parse(sandbox.rootDir).root;
  assert.throws(
    () => assertSafeBatchDirectory(rootDrive, 'stateDir', { enforceSandbox: true }),
    (err) => err.code === 'UNSAFE_ROOT_DIRECTORY'
  );

  // 3. 传入 os.tmpdir() 之外的任意非临时路径立即拦截
  const outsideFakePath = path.join(rootDrive, 'NonTempForbiddenFolder', 'ag-sessions');
  assert.throws(
    () => assertSafeBatchDirectory(outsideFakePath, 'appDataDir', { enforceSandbox: true }),
    (err) => err.code === 'SANDBOX_VIOLATION'
  );

  // 4. 非法路径穿越会话 ID 立即拦截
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

  // 1. 批量置顶 + 撤销验证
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

  // 2. 批量打 #tag 标签归一化与 session_user_tags_v1.json 共享结构校验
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

  // 3. 批量 9 态状态标记全覆盖与非法值拦截
  for (const validStatus of VALID_SESSION_STATUSES) {
    const stRes = batchSetStatus({ sessionIds: [s1.sessionId], status: validStatus }, sandbox.opts);
    assert.equal(stRes.ok, true);
    assert.equal(stRes.status, validStatus);
  }
  const badSt = batchSetStatus({ sessionIds: [s1.sessionId], status: 'unknown_magic_state' }, sandbox.opts);
  assert.equal(badSt.ok, false);
  assert.equal(badSt.code, 'INVALID_STATUS');

  // 4. 批量归档 + cleanup 二次确认拦截与 SHA-256 备份恢复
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

  // 免改盘 returnContent 内存汇总模式校验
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

  // 1. 预评估影响并获取绑定 Project2 的 confirmToken
  const preview = previewBatchImpact({
    action: 'migrate_project',
    sessionIds: [s1.sessionId, s2.sessionId],
    targetProject: sandbox.project2Dir
  }, sandbox.opts);
  assert.equal(preview.ok, true);
  assert.equal(preview.sessionCount, 2);
  assert.ok(preview.totalBytes > 8000);

  // 2. 防篡改拦截：拿 Project2 的 confirmToken 尝试迁移到 Project3，必须被拒绝
  const tamperedProjectRes = batchMigrateSessionsProject({
    sessionIds: [s1.sessionId, s2.sessionId],
    targetProject: sandbox.project3Dir,
    confirmed: true,
    confirmToken: preview.confirmToken
  }, sandbox.opts);
  assert.equal(tamperedProjectRes.ok, false);
  assert.equal(tamperedProjectRes.code, 'CONFIRM_TOKEN_MISMATCH');

  // 3. 正式执行跨项目迁移 Project1 -> Project2
  const migRes = batchMigrateSessionsProject({
    sessionIds: [s1.sessionId, s2.sessionId],
    sourceProject: sandbox.project1Dir,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: preview.confirmToken
  }, sandbox.opts);
  assert.equal(migRes.ok, true);
  assert.equal(migRes.count, 2);

  // 4. 校验备份清单完整性（含 transcriptBrainIndex 快照）
  const backupCheck = verifyBackupIntegrity(migRes.txId, sandbox.opts);
  assert.equal(backupCheck.ok, true);
  assert.ok(backupCheck.manifest.transcriptBrainIndex[s1.sessionId].transcriptSha256);

  // 5. 校验迁移后工作区绑定已原子更新为 Project2，且所有非工作区元数据文件（transcript/img.png/artifact.md）SHA-256 零变动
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

  // 未选中的 s3 必须 100% 原封不动
  const s3Current = scanDirectoryManifestSync(s3Untouched.sessionDir);
  assert.deepEqual(
    s3Current.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s3Untouched.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );

  // 6. 一键事务撤销：所有文件（包括原 Project1 的 workspace.json）必须 100% SHA-256 字节级恢复原状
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

  // 场景 A：第 1 个会话已改写完成，第 2 个会话写后模拟文件意外损坏 1 字节 -> 触发 SHA-256 校验失败并全量回滚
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

  // 场景 B：所有会话磁盘已写完、提交元数据前突发 I/O 异常 -> 同样全量原子回滚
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

  // 先赋予置顶与标签元数据，验证删除再撤销后元数据也能完整恢复
  batchSetPinned({ sessionIds: [s1.sessionId], pinned: true }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s1.sessionId, s2.sessionId], tags: ['#important', '#vision'] }, sandbox.opts);

  // 未确认请求必须拦截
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

  // 执行一键无损撤销
  const undoRes = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.count, 2);
  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);

  // 逐文件核验 transcript.jsonl、二进制 img.png、artifact.md 与空子目录 100% 字节级一致
  for (const seeded of [s1, s2]) {
    const restoredScan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(restoredScan.emptyDirs, seeded.initialManifest.emptyDirs);
    assert.deepEqual(
      restoredScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  // 验证前置置顶与 #tag 标签同样 100% 还原
  const restoredState = getSessionBatchState(sandbox.opts);
  assert.equal(restoredState.sessions[s1.sessionId].pinned, true);
  assert.deepEqual(restoredState.userTags[s1.sessionId], ['important', 'vision']);

  // 重复撤销同一笔已撤销事务应明确拦截提示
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

  // 1. 并发同时写入同一 stateDir，测试 withBatchStateLock 异步互斥队列零丢失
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

  // 2. 模拟 Windows 瞬态 EPERM / EBUSY 句柄锁，验证 renameWithRetrySync 平滑自愈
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
  // 1. 验证全局挂载与方法暴露
  assert.ok(globalThis.__AGSessionBatchManager);
  assert.equal(typeof globalThis.__AGSessionBatchManager.createSessionBatchController, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.buildSessionBatchCss, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.mount, 'function');
  assert.equal(typeof globalThis.__AGSessionBatchManager.start, 'function');
  assert.equal(batchUiModule, globalThis.__AGSessionBatchManager);

  // 2. 源码全文与生成样式零彩色 Emoji 严格扫描
  const uiSourcePath = path.resolve(__dirname, '../src/renderer/session-batch-manager.js');
  const uiSourceCode = fs.readFileSync(uiSourcePath, 'utf8');
  const emojiRegex = /\p{Extended_Pictographic}/u;
  assert.equal(
    emojiRegex.test(uiSourceCode),
    false,
    'session-batch-manager.js 源码必须保持零彩色 Emoji，全部采用线性 SVG'
  );

  // 3. CSS 过渡动画属性严格审计：所有非 none 的 transition 仅允许使用 transform 和 opacity
  const cssText = batchUiModule.buildSessionBatchCss();
  const transitionMatches = Array.from(cssText.matchAll(/transition\s*:\s*([^;]+);/gi));
  assert.ok(transitionMatches.length >= 6);

  for (const m of transitionMatches) {
    const rawVal = m[1].replace(/!important/gi, '').trim();
    if (rawVal === 'none') continue;
    // 先剥离 cubic-bezier(...) 等函数圆括号内部的参数逗号，再按顶层逗号拆分每个过渡声明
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

  // 构造模拟左栏会话列表 DOM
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

  // 同时验证 mount() 与 start() 均暴露且幂等可用
  assert.equal(typeof controller.mount, 'function');
  assert.equal(typeof controller.start, 'function');
  controller.mount();
  controller.start();
  t.after(() => controller.dispose());

  // 渲染后的整个 DOM 同样零彩色 Emoji
  assert.equal(/\p{Extended_Pictographic}/u.test(doc.body.outerHTML), false);

  // 1. 点击「多选管理」按钮开启多选模式
  const toggleBtn = doc.querySelector('[data-testid="ag-batch-toggle-btn"]');
  assert.ok(toggleBtn);
  toggleBtn.click();
  assert.equal(controller.isSelectionMode(), true);

  const cb1 = row1.querySelector('[data-testid="ag-batch-row-checkbox"]');
  const cb4 = row4.querySelector('[data-testid="ag-batch-row-checkbox"]');
  assert.ok(cb1 && cb4);
  assert.equal(cb1.hidden, false);

  // 2. 单击第 1 行，再按住 Shift 点击第 4 行 -> 应自动连选可见的 s1, s2, s4，且跳过被筛选隐藏的 s3
  cb1.click();
  cb4.click({ shiftKey: true });
  assert.deepEqual(
    controller.getSelectedIds().sort(),
    [s1.sessionId, s2.sessionId, s4.sessionId].sort()
  );
  assert.equal(controller.getSelectedIds().includes(s3FilteredOut.sessionId), false);

  // 底部批量操作动作坞已弹出
  const dock = doc.querySelector('[data-testid="ag-batch-action-dock"]');
  assert.ok(dock);
  assert.equal(dock.getAttribute('data-open'), 'true');

  // 3. 测试反选与全选当前筛选可见行
  cb1.click(); // 取消 s1，目前选中 s2, s4
  doc.querySelector('[data-testid="ag-batch-invert-select"]').click();
  assert.deepEqual(controller.getSelectedIds(), [s1.sessionId]);

  doc.querySelector('[data-testid="ag-batch-select-all"]').click();
  assert.deepEqual(
    controller.getSelectedIds().sort(),
    [s1.sessionId, s2.sessionId, s4.sessionId].sort()
  );

  // 4. 通过 UI 执行批量打 #tag
  doc.querySelector('[data-testid="ag-batch-act-tags"]').click();
  const tagInput = doc.querySelector('[data-testid="ag-batch-tag-input"]');
  tagInput.value = '#MigrationReady #BatchUI';
  await controller.executeTagUpdateBatch('add');
  assert.deepEqual(
    getSessionBatchState(sandbox.opts).userTags[s1.sessionId],
    ['migrationready', 'batchui']
  );

  // 5. 点击「跨项目迁移...」弹出二次确认安全对话框并迁移至 Project2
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

  // 6. 重新勾选 s1, s2 执行「批量删除」二次确认 -> 验证「已自动备份 · 一键撤销」横条与无损恢复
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

  // 点击一键撤销恢复
  const undoRes = await controller.triggerUndo();
  assert.equal(undoRes.ok, true);
  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);
  assert.equal(row1.hidden, false);
  assert.equal(row2.hidden, false);

  // 核验恢复后的二进制图片 img.png 与迁移后的 workspace.json 100% 字节无损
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

  // 为会话 2 构造包含多轮首尾不同提问与工具调用路径的真实 transcript.jsonl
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

  // 1. 直接调用 buildBatchHandoffBrief 校验结构化返回与 Markdown 交接提示词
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

  // 严格只读验证：生成交接简报前后会话目录逐文件 SHA-256 零变动
  assert.deepEqual(scanDirectoryManifestSync(s1.sessionDir).files, beforeS1Scan.files);
  assert.deepEqual(scanDirectoryManifestSync(s2.sessionDir).files, beforeS2Scan.files);

  // 2. 前端动作坞 actHandoff 按钮点击、剪贴板一键写入与成功提示验证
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

  // 切换英文与繁体中文验证按钮文案动态同步
  controller.setLang('en');
  assert.ok(handoffBtn.textContent.includes('Handoff brief'));
  controller.setLang('zh-TW');
  assert.ok(handoffBtn.textContent.includes('交接簡報'));
  controller.setLang('zh-CN');

  // 点击按钮（或调用控制器动作）一键生成并写入剪贴板
  handoffBtn.click();
  // 等待异步 transcript 流式读取与剪贴板通知完成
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
