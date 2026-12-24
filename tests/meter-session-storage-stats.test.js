'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const storageStats = require('../lib/meter-session-storage-stats.js');
const storageUi = require('../src/renderer/session-storage-ui.js');

const COLOR_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

async function createIsolatedTempRoot(t, prefix = 'acv-storage-stats-test-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writeAgedFile(absPath, sizeOrContent, mtimeMs) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  const buf = typeof sizeOrContent === 'number'
    ? crypto.randomBytes(sizeOrContent)
    : Buffer.isBuffer(sizeOrContent)
      ? sizeOrContent
      : Buffer.from(String(sizeOrContent), 'utf8');
  await fsp.writeFile(absPath, buf);
  if (Number.isFinite(mtimeMs)) {
    const dt = new Date(mtimeMs);
    await fsp.utimes(absPath, dt, dt);
  }
  return { size: buf.length, sha256: sha256Hex(buf) };
}

/**
 * 轻量级纯内存 DOM 树（零外部浏览器进程），支持选择器查询、属性/事件分发与挂载卸载全流程断言。
 */
function createMiniDom() {
  class MiniClassList {
    constructor(owner) {
      this._owner = owner;
    }
    _tokens() {
      return String(this._owner.className || '').split(/\s+/).filter(Boolean);
    }
    contains(cls) {
      return this._tokens().includes(cls);
    }
    add(...items) {
      const set = new Set(this._tokens());
      for (const it of items) if (it) set.add(it);
      this._owner.className = Array.from(set).join(' ');
    }
    remove(...items) {
      const set = new Set(this._tokens());
      for (const it of items) set.delete(it);
      this._owner.className = Array.from(set).join(' ');
    }
    toggle(cls, force) {
      const next = force !== undefined ? Boolean(force) : !this.contains(cls);
      if (next) this.add(cls);
      else this.remove(cls);
      return next;
    }
  }

  class MiniElement {
    constructor(tagName, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.classList = new MiniClassList(this);
      this._text = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.type = '';
      this.placeholder = '';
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

    get firstElementChild() {
      return this.children[0] || null;
    }

    get lastElementChild() {
      return this.children[this.children.length - 1] || null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }

    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? (this.parentElement.children[idx - 1] || null) : null;
    }

    get id() {
      return this.attributes.get('id') || '';
    }

    set id(val) {
      if (val === '' || val === null || val === undefined) this.attributes.delete('id');
      else this.attributes.set('id', String(val));
    }

    get className() {
      return this.attributes.get('class') || '';
    }

    set className(val) {
      if (!val) this.attributes.delete('class');
      else this.attributes.set('class', String(val));
    }

    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }

    set textContent(val) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._innerHTML = '';
      this._text = String(val ?? '');
    }

    get innerHTML() {
      if (this._innerHTML && this.children.length === 0) return this._innerHTML;
      const childHtml = this.children.map((c) => c.outerHTML).join('');
      return `${this._text}${childHtml}`;
    }

    set innerHTML(html) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      const raw = String(html ?? '');
      this._innerHTML = raw;
      // 解析顶层常见包裹标签（如 <svg ...>...</svg> 与 <span ...>...</span>）以便子选择器正常命中
      const tagRe = /<(svg|span|div|button)([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match;
      while ((match = tagRe.exec(raw)) !== null) {
        const child = this.ownerDocument.createElement(match[1]);
        const attrPart = match[2] || '';
        const innerPart = match[3] || '';
        for (const am of attrPart.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
          child.setAttribute(am[1], am[2]);
        }
        if (match[1].toLowerCase() === 'svg') {
          child._innerHTML = innerPart;
        } else {
          child.textContent = innerPart.replace(/<[^>]+>/g, '');
        }
        this.appendChild(child);
      }
    }

    get outerHTML() {
      const tag = this.tagName.toLowerCase();
      const attrs = Array.from(this.attributes.entries())
        .map(([k, v]) => ` ${k}="${v}"`)
        .join('');
      return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
    }

    setAttribute(name, value) {
      const k = String(name);
      const v = String(value ?? '');
      this.attributes.set(k, v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = v;
      }
    }

    getAttribute(name) {
      const k = String(name);
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }

    removeAttribute(name) {
      const k = String(name);
      this.attributes.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      if (newNode.parentElement) newNode.parentElement.removeChild(newNode);
      newNode.parentElement = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }

    remove() {
      if (this.parentElement) {
        this.parentElement.removeChild(this);
      }
    }

    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      const ev = event || { type: '' };
      if (!ev.target) ev.target = this;
      let stopped = false;
      ev.stopPropagation = () => { stopped = true; };
      ev.preventDefault = () => { ev.defaultPrevented = true; };

      let cur = this;
      while (cur) {
        const set = cur.listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) {
            fn(ev);
          }
        }
        if (stopped) break;
        cur = cur.parentElement;
      }
      if (!stopped && this.ownerDocument) {
        const docSet = this.ownerDocument.listeners.get(ev.type);
        if (docSet) {
          for (const fn of Array.from(docSet)) {
            fn(ev);
          }
        }
      }
      return !ev.defaultPrevented;
    }

    click() {
      if (this.disabled) return;
      if (this.tagName === 'INPUT' && this.type === 'checkbox') {
        this.checked = !this.checked;
        this.dispatchEvent({ type: 'change' });
      }
      this.dispatchEvent({ type: 'click' });
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
      const groups = splitTopLevelSelectorGroups(selector);
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (groups.some((g) => matchesSimpleCompoundSelector(child, g))) {
            out.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  function splitTopLevelSelectorGroups(sel) {
    const parts = [];
    let buf = '';
    let bracketDepth = 0;
    for (const ch of String(sel || '')) {
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      if (ch === ',' && bracketDepth === 0) {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) parts.push(buf.trim());
    return parts;
  }

  function matchesSingleCompound(el, compound) {
    let rem = compound.trim();
    if (!rem) return false;

    // tag
    const tagMatch = rem.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[1].toUpperCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }

    while (rem.length > 0) {
      if (rem.startsWith('#')) {
        const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m) return false;
        if (el.id !== m[1]) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('.')) {
        const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m) return false;
        if (!el.classList.contains(m[1])) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('[')) {
        const closeIdx = rem.indexOf(']');
        if (closeIdx < 0) return false;
        const inner = rem.slice(1, closeIdx).trim();
        rem = rem.slice(closeIdx + 1);

        const attrMatch = inner.match(/^([a-zA-Z0-9_:-]+)(?:(\*=|=)"([^"]*)"(?:\s+([iI]))?)?$/);
        if (!attrMatch) return false;
        const [, attrName, op, expected, caseFlag] = attrMatch;
        const actual = el.getAttribute(attrName);
        if (actual === null) return false;
        if (op) {
          const a = caseFlag ? actual.toLowerCase() : actual;
          const b = caseFlag ? expected.toLowerCase() : expected;
          if (op === '=' && a !== b) return false;
          if (op === '*=' && !a.includes(b)) return false;
        }
        continue;
      }
      return false;
    }
    return true;
  }

  function matchesSimpleCompoundSelector(el, selector) {
    // 支持后代空格复合选择器，如 "#ag-storage-cleanup-modal .ag-scc-row"
    const segments = [];
    let cur = '';
    let depth = 0;
    for (const ch of selector.trim()) {
      if (ch === '[') depth += 1;
      else if (ch === ']') depth = Math.max(0, depth - 1);
      if (/\s/.test(ch) && depth === 0) {
        if (cur) {
          segments.push(cur);
          cur = '';
        }
      } else {
        cur += ch;
      }
    }
    if (cur) segments.push(cur);
    if (segments.length === 0) return false;

    if (!matchesSingleCompound(el, segments[segments.length - 1])) return false;
    let ancestor = el.parentElement;
    for (let i = segments.length - 2; i >= 0; i -= 1) {
      while (ancestor && !matchesSingleCompound(ancestor, segments[i])) {
        ancestor = ancestor.parentElement;
      }
      if (!ancestor) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  }

  const doc = {
    listeners: new Map(),
    documentElement: null,
    head: null,
    body: null,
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
      if (!doc.listeners.has(type)) doc.listeners.set(type, new Set());
      doc.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      doc.listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = doc.listeners.get(ev.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    }
  };

  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  return { document: doc, window: { document: doc } };
}

test('1. 多会话四分类磁盘占用精确统计与字节加总恒等校验', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 24, 0, 0, 0);
  const oldMtime = nowMs - 6 * 24 * 60 * 60 * 1000; // 6 天前（可回收）
  const recentMtime = nowMs - 4 * 60 * 60 * 1000; // 4 小时前（活跃不可回收）

  // 会话 A：完整覆盖 4 大分类 + 外部 .pb + 过期/新近临时文件
  const sessA = 'conv-alpha-001';
  const brainA = path.join(appDataDir, 'brain', sessA);
  const aPb = await writeAgedFile(path.join(appDataDir, 'conversations', `${sessA}.pb`), 4096, oldMtime);
  const aTr1 = await writeAgedFile(path.join(brainA, '.system_generated', 'logs', 'transcript.jsonl'), 12000, oldMtime);
  const aTr2 = await writeAgedFile(path.join(brainA, '.system_generated', 'logs', 'transcript_full.jsonl'), 28000, oldMtime);
  const aMed1 = await writeAgedFile(path.join(brainA, '.user_uploaded', 'mockup.png'), 64000, oldMtime);
  const aMed2 = await writeAgedFile(path.join(brainA, 'demo-recording.mp4'), 120000, recentMtime);
  const aTmpOldStep = await writeAgedFile(path.join(brainA, '.system_generated', 'steps', '14', 'output.txt'), 40000, oldMtime);
  const aTmpRecentStep = await writeAgedFile(path.join(brainA, '.system_generated', 'steps', '15', 'output.txt'), 36000, recentMtime);
  const aTmpOldTask = await writeAgedFile(path.join(brainA, '.system_generated', 'tasks', 'worker.log'), 24000, oldMtime);
  const aTmpOldScratch = await writeAgedFile(path.join(brainA, 'scratch', 'draft-data.json'), 5000, oldMtime);
  const aArt1 = await writeAgedFile(path.join(brainA, 'implementation_plan.md'), 7200, recentMtime);
  const aArt2 = await writeAgedFile(path.join(brainA, 'walkthrough.md'), 3800, recentMtime);

  // 会话 B：中型会话
  const sessB = 'conv-beta-002';
  const brainB = path.join(appDataDir, 'brain', sessB);
  const bTr = await writeAgedFile(path.join(brainB, 'transcript.jsonl'), 9500, recentMtime);
  const bMed = await writeAgedFile(path.join(brainB, 'voice.wav'), 31000, recentMtime);
  const bScratch = await writeAgedFile(path.join(brainB, 'scratch', 'probe.txt'), 2200, oldMtime);
  const bArt = await writeAgedFile(path.join(brainB, 'notes.md'), 1800, recentMtime);

  // 会话 C：仅存在 conversations/<id>.pb 的纯账本会话
  const sessC = 'conv-pb-only-003';
  const cPb = await writeAgedFile(path.join(appDataDir, 'conversations', `${sessC}.pb`), 6144, recentMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const res = await scanner.scanAllSessionsStorage({ nowMs, minAgeDays: 3 });
  assert.equal(res.ok, true);
  assert.equal(res.sessions.length, 3);

  const statA = res.sessionById[sessA];
  assert.ok(statA, '应包含会话 A 统计');
  const expectedATranscript = aPb.size + aTr1.size + aTr2.size;
  const expectedAMedia = aMed1.size + aMed2.size;
  const expectedATemp = aTmpOldStep.size + aTmpRecentStep.size + aTmpOldTask.size + aTmpOldScratch.size;
  const expectedAArtifact = aArt1.size + aArt2.size;
  const expectedAReclaim = aTmpOldStep.size + aTmpOldTask.size + aTmpOldScratch.size;

  assert.equal(statA.transcriptBytes, expectedATranscript);
  assert.equal(statA.mediaBytes, expectedAMedia);
  assert.equal(statA.tempSystemBytes, expectedATemp);
  assert.equal(statA.artifactOtherBytes, expectedAArtifact);
  assert.equal(
    statA.totalBytes,
    statA.transcriptBytes + statA.mediaBytes + statA.tempSystemBytes + statA.artifactOtherBytes,
    '会话 A 四分类字节之和必须精确等于 totalBytes'
  );
  assert.equal(statA.protectedBytes, expectedATranscript);
  assert.equal(statA.reclaimableBytes, expectedAReclaim, '仅过期临时日志与 scratch 计入可安全回收空间，新近步骤输出不计入');

  const statB = res.sessionById[sessB];
  assert.equal(statB.transcriptBytes, bTr.size);
  assert.equal(statB.mediaBytes, bMed.size);
  assert.equal(statB.tempSystemBytes, bScratch.size);
  assert.equal(statB.artifactOtherBytes, bArt.size);
  assert.equal(statB.totalBytes, bTr.size + bMed.size + bScratch.size + bArt.size);
  assert.equal(statB.reclaimableBytes, bScratch.size);

  const statC = res.sessionById[sessC];
  assert.equal(statC.transcriptBytes, cPb.size);
  assert.equal(statC.totalBytes, cPb.size);
  assert.equal(statC.reclaimableBytes, 0);

  // 验证全局 totals 100% 精确等于所有会话之和
  assert.equal(
    res.totals.totalBytes,
    res.totals.transcriptBytes + res.totals.mediaBytes + res.totals.tempSystemBytes + res.totals.artifactOtherBytes
  );
  assert.equal(res.totals.totalBytes, statA.totalBytes + statB.totalBytes + statC.totalBytes);
  assert.equal(res.totals.reclaimableBytes, expectedAReclaim + bScratch.size);
});

test('2. 子目录 mtimeMs 增量缓存命中零重扫、磁盘持久化恢复与局部变更单目录重扫', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 24, 2, 0, 0);
  const oldMtime = nowMs - 5 * 24 * 60 * 60 * 1000;

  const s1 = 'sess-cache-1';
  const s2 = 'sess-cache-2';
  await writeAgedFile(path.join(appDataDir, 'brain', s1, '.system_generated', 'logs', 'transcript.jsonl'), 8000, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', s1, '.user_uploaded', 'pic.webp'), 25000, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', s1, 'scratch', 'a.tmp'), 3000, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', s2, '.system_generated', 'logs', 'transcript.jsonl'), 11000, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', s2, 'doc.md'), 4500, oldMtime);

  const scanner1 = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const first = await scanner1.scanAllSessionsStorage({ nowMs, persistNow: true });
  assert.ok(first.metrics.readdirCount > 0, '首次扫描应执行目录读取');
  const cacheFilePath = path.join(stateDir, 'session_storage_stats_cache_v1.json');
  const cacheStat = await fsp.stat(cacheFilePath);
  assert.ok(cacheStat.size > 20, '应落盘生成 session_storage_stats_cache_v1.json');

  // 第二次在同实例扫描未改动目录：0 次 readdir
  const second = await scanner1.scanAllSessionsStorage({ nowMs });
  assert.equal(second.metrics.readdirCount, 0, '未改动会话再次扫描必须 0 次 readdir');
  assert.equal(second.metrics.cacheHitSessions, 2);
  assert.equal(second.sessionById[s1].fromCache, true);
  assert.equal(second.sessionById[s2].fromCache, true);
  assert.equal(second.totals.totalBytes, first.totals.totalBytes);

  // 冷启动全新实例读取持久化缓存文件：依然 0 次 readdir
  const scanner2 = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });
  const coldHit = await scanner2.scanAllSessionsStorage({ nowMs });
  assert.equal(coldHit.metrics.readdirCount, 0, '新实例加载磁盘缓存后未改动目录必须 0 次 readdir');
  assert.equal(coldHit.totals.totalBytes, first.totals.totalBytes);

  // 仅在 s1/scratch 下新增一个文件（触动 s1/scratch 目录 mtime），s2 与 s1/.user_uploaded 不应被重扫
  await writeAgedFile(path.join(appDataDir, 'brain', s1, 'scratch', 'b.tmp'), 5000, oldMtime);
  const bumpTime = new Date(nowMs);
  await fsp.utimes(path.join(appDataDir, 'brain', s1, 'scratch'), bumpTime, bumpTime);

  const partial = await scanner2.scanAllSessionsStorage({ nowMs });
  assert.equal(partial.sessionById[s2].fromCache, true, '未改动历史会话 s2 保持完整缓存命中');
  assert.equal(partial.sessionById[s1].partialCacheHit, true, '仅 scratch 子目录变动的会话 s1 应触发局部增量重扫');
  assert.equal(partial.metrics.readdirCount, 1, '仅对变动的 scratch 子目录执行 1 次 readdir');
  assert.equal(partial.totals.totalBytes, first.totals.totalBytes + 5000);

  // 验证热文件 transcript.jsonl 原地追加（即使强行把父目录 mtime 锁回旧值）仍能准确感知字节增长
  const logsDir = path.join(appDataDir, 'brain', s2, '.system_generated', 'logs');
  const logsBeforeStat = await fsp.stat(logsDir);
  const s2TranscriptPath = path.join(logsDir, 'transcript.jsonl');
  await fsp.appendFile(s2TranscriptPath, Buffer.alloc(1024, 'x'));
  await fsp.utimes(logsDir, logsBeforeStat.atime, logsBeforeStat.mtime);

  const hotUpdated = await scanner2.scanAllSessionsStorage({ nowMs });
  assert.equal(hotUpdated.sessionById[s2].transcriptBytes, 11000 + 1024, '核心 transcript 原地追加后字节数应实时更新');
});

test('3. 安全瘦身清理接口：confirmed 门禁、transcript 核心账本硬件锁死保护与保险箱 SHA-256 备份还原', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 24, 6, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000; // 10 天前

  const cid = 'conv-secure-clean-01';
  const brainDir = path.join(appDataDir, 'brain', cid);

  // 全部故意设为 10 天前过期时间戳，测试核心对话记录、媒体与产物是否会被误删
  const pbPath = path.join(appDataDir, 'conversations', `${cid}.pb`);
  const trPath = path.join(brainDir, '.system_generated', 'logs', 'transcript.jsonl');
  const trFullPath = path.join(brainDir, '.system_generated', 'logs', 'transcript_full.jsonl');
  const rootTrPath = path.join(brainDir, 'transcript.jsonl');
  const mediaPath = path.join(brainDir, '.user_uploaded', 'design.png');
  const mdPath = path.join(brainDir, 'task.md');

  const pbMeta = await writeAgedFile(pbPath, 'protobuf-core-ledger-bytes', expiredMtime);
  const trMeta = await writeAgedFile(trPath, '{"turn":1,"text":"hello"}\n', expiredMtime);
  const trFullMeta = await writeAgedFile(trFullPath, '{"turn":1,"full":"world"}\n', expiredMtime);
  const rootTrMeta = await writeAgedFile(rootTrPath, '{"legacy":true}\n', expiredMtime);
  const mediaMeta = await writeAgedFile(mediaPath, 18000, expiredMtime);
  const mdMeta = await writeAgedFile(mdPath, '# Task Plan\n- item 1\n', expiredMtime);

  // 可安全瘦身的过期临时生成物
  const stepLogPath = path.join(brainDir, '.system_generated', 'steps', '99', 'output.txt');
  const taskLogPath = path.join(brainDir, '.system_generated', 'tasks', 'bg-compile.log');
  const scratchPath = path.join(brainDir, 'scratch', 'temp-analysis.json');

  const stepMeta = await writeAgedFile(stepLogPath, 32 * 1024, expiredMtime);
  const taskMeta = await writeAgedFile(taskLogPath, 24 * 1024, expiredMtime);
  const scratchMeta = await writeAgedFile(scratchPath, '{"scratch":12345}', expiredMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const beforeScan = await scanner.scanSessionStorage(cid, { nowMs, minAgeDays: 3 });
  assert.equal(beforeScan.ok, true);
  const expectedReclaim = stepMeta.size + taskMeta.size + scratchMeta.size;
  assert.equal(beforeScan.session.reclaimableBytes, expectedReclaim);

  // 3.1 未显式传 confirmed === true 必须拒绝执行
  const unconfirmed1 = await scanner.reclaimSessionTempStorage({ nowMs });
  assert.equal(unconfirmed1.ok, false);
  assert.equal(unconfirmed1.errorCode, 'CONFIRMATION_REQUIRED');
  const unconfirmed2 = await scanner.reclaimSessionTempStorage({ confirmed: 'true', nowMs });
  assert.equal(unconfirmed2.ok, false);
  assert.equal(unconfirmed2.errorCode, 'CONFIRMATION_REQUIRED');
  assert.ok(fs.existsSync(stepLogPath), '未确认时不得删除任何临时文件');

  // 3.2 即使恶意传入受保护分类与 transcript 路径，核心对话记录与产物也必须 100% 完好无损
  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    minAgeDays: 3,
    conversationIds: [cid],
    categories: ['transcriptBytes', 'mediaBytes', 'artifactOtherBytes', 'tempSystemBytes']
  });

  assert.equal(reclaimRes.ok, true);
  assert.ok(reclaimRes.txId && storageStats.isValidTxId(reclaimRes.txId));
  assert.equal(reclaimRes.reclaimedBytes, expectedReclaim);
  assert.equal(reclaimRes.deletedFileCount, 3);
  assert.ok(reclaimRes.blockedProtectedCount >= 3, '应记录拦截的非临时分类请求');

  // 核验受保护文件字节与哈希完全未变
  for (const [p, meta] of [
    [pbPath, pbMeta],
    [trPath, trMeta],
    [trFullPath, trFullMeta],
    [rootTrPath, rootTrMeta],
    [mediaPath, mediaMeta],
    [mdPath, mdMeta]
  ]) {
    const buf = await fsp.readFile(p);
    assert.equal(buf.length, meta.size, `受保护文件大小不可变化: ${p}`);
    assert.equal(sha256Hex(buf), meta.sha256, `受保护文件哈希不可变化: ${p}`);
  }

  // 核验 3 个过期临时文件已被清理
  assert.equal(fs.existsSync(stepLogPath), false);
  assert.equal(fs.existsSync(taskLogPath), false);
  assert.equal(fs.existsSync(scratchPath), false);

  const afterCleanScan = await scanner.scanSessionStorage(cid, { nowMs, minAgeDays: 3 });
  assert.equal(afterCleanScan.session.totalBytes, beforeScan.session.totalBytes - expectedReclaim);
  assert.equal(afterCleanScan.session.reclaimableBytes, 0);
  assert.equal(afterCleanScan.session.transcriptBytes, beforeScan.session.transcriptBytes);

  // 3.3 保险箱事务记录查询与一键原位还原（校验字节与 SHA-256 完全一致）
  const txList = await scanner.listReclaimTransactions();
  assert.equal(txList.length, 1);
  assert.equal(txList[0].txId, reclaimRes.txId);

  const restoreRes = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredBytes, expectedReclaim);
  assert.equal(restoreRes.restoredFileCount, 3);

  for (const [p, meta] of [
    [stepLogPath, stepMeta],
    [taskLogPath, taskMeta],
    [scratchPath, scratchMeta]
  ]) {
    const restoredBuf = await fsp.readFile(p);
    assert.equal(restoredBuf.length, meta.size);
    assert.equal(sha256Hex(restoredBuf), meta.sha256, `还原后文件 SHA-256 必须与清理前一致: ${p}`);
  }

  const afterRestoreScan = await scanner.scanSessionStorage(cid, { nowMs, minAgeDays: 3 });
  assert.equal(afterRestoreScan.session.totalBytes, beforeScan.session.totalBytes);
  assert.equal(afterRestoreScan.session.tempSystemBytes, beforeScan.session.tempSystemBytes);
});

test('4. 前端存储展示模块：全局契约、紧凑字节格式化、左栏微标/顶栏明细卡/清理中心交互与卸载清理', async () => {
  // 4.1 校验 globalThis.__AGSessionStorageUi 导出契约
  assert.ok(globalThis.__AGSessionStorageUi, '应挂载 globalThis.__AGSessionStorageUi');
  assert.equal(typeof globalThis.__AGSessionStorageUi.createSessionStorageUiController, 'function');
  assert.equal(typeof globalThis.__AGSessionStorageUi.buildSessionStorageCss, 'function');
  assert.equal(typeof globalThis.__AGSessionStorageUi.formatCompactBytes, 'function');

  // 4.2 校验紧凑与完整字节格式化
  const { formatCompactBytes, buildSessionStorageCss, createSessionStorageUiController } = storageUi;
  assert.equal(formatCompactBytes(0), '0B');
  assert.equal(formatCompactBytes(512), '512B');
  assert.equal(formatCompactBytes(420 * 1024), '420K');
  assert.equal(formatCompactBytes(Math.round(3.8 * 1024 * 1024)), '3.8M');
  assert.equal(formatCompactBytes(128 * 1024 * 1024), '128M');
  assert.equal(formatCompactBytes(Math.round(1.5 * 1024 * 1024 * 1024)), '1.5G');
  assert.equal(formatCompactBytes(Math.round(12.4 * 1024 * 1024), { fullUnit: true }), '12.4 MB');

  const cssText = buildSessionStorageCss();
  assert.ok(cssText.includes('[data-testid="conversation-row-sidebar"]'));
  assert.ok(cssText.includes('translate3d'), '悬浮与退让过渡应采用 GPU transform');
  assert.ok(cssText.includes('[data-theme="light"]'), '样式表应包含浅色主题规则');
  assert.equal(COLOR_EMOJI_RE.test(cssText), false, 'CSS 中不应包含彩色 Emoji');

  // 4.3 构造宿主侧栏会话列表与顶栏 DOM，验证挂载、交互、排序、回收/还原与卸载
  const { document: doc, window: win } = createMiniDom();

  const sidebar = doc.createElement('aside');
  const makeRow = (id, title, active = false) => {
    const row = doc.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', id);
    if (active) row.setAttribute('aria-selected', 'true');
    const titleWrap = doc.createElement('div');
    titleWrap.className = 'min-w-0';
    const titleSpan = doc.createElement('span');
    titleSpan.className = 'truncate';
    titleSpan.textContent = title;
    titleWrap.appendChild(titleSpan);
    const actions = doc.createElement('div');
    actions.className = 'agy-row-actions';
    row.appendChild(titleWrap);
    row.appendChild(actions);
    sidebar.appendChild(row);
    return row;
  };

  const rowSmall = makeRow('sess-small', '轻量配置排查', false);
  const rowActive = makeRow('sess-active', '主架构重构方案', true);
  const rowHuge = makeRow('sess-huge', '多模态视频渲染重任务', false);
  doc.body.appendChild(sidebar);

  const header = doc.createElement('header');
  header.setAttribute('data-testid', 'conversation-header');
  const headerTitle = doc.createElement('h1');
  headerTitle.className = 'conv-title';
  headerTitle.textContent = '主架构重构方案';
  header.appendChild(headerTitle);
  doc.body.appendChild(header);

  const MB = 1024 * 1024;
  let currentSnapshot = {
    sessions: [
      {
        conversationId: 'sess-small',
        totalBytes: 420 * 1024,
        transcriptBytes: 300 * 1024,
        mediaBytes: 0,
        tempSystemBytes: 20 * 1024,
        artifactOtherBytes: 100 * 1024,
        reclaimableBytes: 0,
        fileCount: 4
      },
      {
        conversationId: 'sess-active',
        totalBytes: Math.round(12.4 * MB),
        transcriptBytes: Math.round(2.4 * MB),
        mediaBytes: Math.round(3.0 * MB),
        tempSystemBytes: Math.round(6.0 * MB),
        artifactOtherBytes: Math.round(1.0 * MB),
        reclaimableBytes: Math.round(5.0 * MB),
        fileCount: 19
      },
      {
        conversationId: 'sess-huge',
        totalBytes: 128 * MB,
        transcriptBytes: 8 * MB,
        mediaBytes: 90 * MB,
        tempSystemBytes: 26 * MB,
        artifactOtherBytes: 4 * MB,
        reclaimableBytes: 22 * MB,
        fileCount: 64
      }
    ]
  };

  const reclaimCalls = [];
  const restoreCalls = [];

  const ctrl = createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    initialSnapshot: currentSnapshot,
    fetchStorageStats: async () => currentSnapshot,
    onReclaimStorage: async (payload) => {
      reclaimCalls.push(payload);
      // 模拟选中会话的临时可回收空间清零，但核心 transcriptBytes 不变
      const targetSet = new Set(payload.conversationIds || []);
      let freed = 0;
      currentSnapshot = {
        sessions: currentSnapshot.sessions.map((s) => {
          if (!targetSet.has(s.conversationId)) return s;
          const rec = s.reclaimableBytes;
          freed += rec;
          return {
            ...s,
            totalBytes: s.totalBytes - rec,
            tempSystemBytes: s.tempSystemBytes - rec,
            reclaimableBytes: 0
          };
        })
      };
      return {
        ok: true,
        txId: 'tx_1766534000000_abcdef1234',
        reclaimedBytes: freed,
        deletedFileCount: 7
      };
    },
    onRestoreStorage: async (txId) => {
      restoreCalls.push(txId);
      return {
        ok: true,
        txId,
        restoredBytes: 27 * MB,
        restoredFileCount: 7
      };
    }
  });

  ctrl.start();

  // 验证样式注入与左栏微标
  assert.ok(doc.getElementById('ag-session-storage-ui-styles'));
  const badgeSmall = rowSmall.querySelector('span[data-ag-session-storage-badge="true"]');
  const badgeActive = rowActive.querySelector('span[data-ag-session-storage-badge="true"]');
  const badgeHuge = rowHuge.querySelector('span[data-ag-session-storage-badge="true"]');

  assert.equal(badgeSmall.textContent, '420K');
  assert.equal(badgeSmall.getAttribute('data-storage-warn'), null);
  assert.equal(badgeActive.textContent, '12.4M');
  assert.equal(badgeHuge.textContent, '128M');
  assert.equal(badgeHuge.getAttribute('data-storage-warn'), 'amber', '超过 50MB 的会话微标应带柔和琥珀色提醒属性');

  // 验证顶栏完整占用胶囊与四分类明细悬浮卡
  const topPill = doc.getElementById('ag-topbar-storage-pill');
  const topPopover = doc.getElementById('ag-topbar-storage-popover');
  assert.ok(topPill, '顶栏应挂载磁盘占用胶囊');
  assert.ok(topPill.innerHTML.includes('<svg'), '顶栏胶囊应包含单色线性硬盘 SVG');
  assert.ok(topPill.textContent.includes('12.4 MB'));
  assert.equal(topPopover.querySelectorAll('.ag-st-cat-row').length, 4, '明细悬浮卡应完整展示 4 大分类');
  assert.equal(COLOR_EMOJI_RE.test(doc.body.outerHTML), false, '挂载后的界面 DOM 不得包含任何彩色 Emoji');

  // 点击明细卡内按钮打开存储清理中心模态抽屉
  const openCenterBtn = doc.getElementById('ag-topbar-open-cleanup-btn');
  assert.ok(openCenterBtn);
  openCenterBtn.click();
  assert.equal(ctrl.isCleanupCenterOpen(), true);

  const modal = doc.getElementById('ag-storage-cleanup-modal');
  assert.ok(modal);
  assert.equal(COLOR_EMOJI_RE.test(modal.outerHTML), false, '存储清理中心抽屉不得包含任何彩色 Emoji');

  // 验证排行榜默认按可回收大小倒序：sess-huge (22M) -> sess-active (5M) -> sess-small (0)
  const getRenderedOrder = () => modal
    .querySelectorAll('.ag-scc-row')
    .map((r) => r.getAttribute('data-session-row-id'));
  assert.deepEqual(getRenderedOrder(), ['sess-huge', 'sess-active', 'sess-small']);

  // 切换按附件大小排序：sess-huge (90M) -> sess-active (3M) -> sess-small (0)
  const sortMediaBtn = modal.querySelector('button[data-ag-scc-sort="media"]');
  sortMediaBtn.click();
  assert.deepEqual(doc.getElementById('ag-storage-cleanup-modal').querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')), [
    'sess-huge',
    'sess-active',
    'sess-small'
  ]);

  // 搜索过滤验证
  const searchInput = doc.getElementById('ag-scc-search-input');
  searchInput.value = '主架构';
  searchInput.dispatchEvent({ type: 'input' });
  assert.deepEqual(doc.getElementById('ag-storage-cleanup-modal').querySelectorAll('.ag-scc-row').map((r) => r.getAttribute('data-session-row-id')), [
    'sess-active'
  ]);
  searchInput.value = '';
  searchInput.dispatchEvent({ type: 'input' });

  // 触发一键安全回收（默认已勾选所有可回收会话 sess-huge 与 sess-active）
  const reclaimBtn = doc.getElementById('ag-scc-reclaim-btn');
  assert.equal(reclaimBtn.disabled, false);
  reclaimBtn.click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(reclaimCalls.length, 1);
  assert.equal(reclaimCalls[0].confirmed, true);
  assert.deepEqual(reclaimCalls[0].conversationIds.sort(), ['sess-active', 'sess-huge']);

  // 回收后左栏与顶栏实时刷新，且出现一键撤销还原按钮
  assert.equal(rowActive.querySelector('span[data-ag-session-storage-badge="true"]').textContent, '7.4M');
  const undoBtn = doc.getElementById('ag-scc-undo-restore-btn');
  assert.ok(undoBtn, '回收完成后应展示一键撤销并还原按钮');
  undoBtn.click();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(restoreCalls, ['tx_1766534000000_abcdef1234']);

  // 浅色主题切换验证
  ctrl.setTheme('light');
  assert.equal(doc.getElementById('ag-storage-cleanup-modal').getAttribute('data-theme'), 'light');

  // 4.4 卸载清理验证：所有注入的样式、微标、顶栏胶囊与模态框全部移除，不留残余节点或标记属性
  ctrl.dispose();
  assert.equal(ctrl.isCleanupCenterOpen(), false);
  assert.equal(doc.getElementById('ag-session-storage-ui-styles'), null);
  assert.equal(doc.getElementById('ag-topbar-storage-wrap'), null);
  assert.equal(doc.getElementById('ag-storage-cleanup-modal'), null);
  assert.equal(doc.querySelectorAll('span[data-ag-session-storage-badge="true"]').length, 0);
  assert.equal(doc.querySelectorAll('[data-ag-has-storage-badge]').length, 0);
});

test('5. 路径穿越拦截、TOCTOU 活跃写入保护与保险箱篡改校验防御', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 24, 8, 0, 0);
  const expiredMtime = nowMs - 8 * 24 * 60 * 60 * 1000;

  // 非法会话 ID 拦截
  assert.equal(storageStats.isValidConversationId('../escape'), false);
  assert.equal(storageStats.isValidConversationId('a/b'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('../secret.txt'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('.system_generated/logs/transcript.jsonl'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('conversations/abc.pb'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('.user_uploaded/photo.png'), false);

  const cid = 'conv-tamper-guard';
  const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'payload.bin');
  await writeAgedFile(scratchFile, 8192, expiredMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const rec = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(rec.ok, true);
  assert.ok(rec.txId);

  // 非法 txId 还原请求应安全拒绝
  const badTx = await scanner.restoreReclaimedStorage('../evil_tx');
  assert.equal(badTx.ok, false);
  assert.equal(badTx.errorCode, 'INVALID_TX_ID');

  // 故意篡改 manifest 中的 totalReclaimedBytes 破坏 manifestHash，验证还原器拒绝恢复损坏清单
  const manifestPath = rec.vaultManifestPath;
  const rawManifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
  const tampered = { ...rawManifest, totalReclaimedBytes: rawManifest.totalReclaimedBytes + 999 };
  await fsp.writeFile(manifestPath, JSON.stringify(tampered, null, 2), 'utf8');

  const tamperedRes = await scanner.restoreReclaimedStorage(rec.txId);
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.errorCode, 'MANIFEST_HASH_MISMATCH');
  assert.equal(fs.existsSync(scratchFile), false, '清单完整性未通过时不得向会话目录写入未知文件');
});

