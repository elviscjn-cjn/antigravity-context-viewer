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

const FORBIDDEN_EMOJI_RE = /[\u{1F000}-\u{1FAFF}\uFE0F]/u;
const MB = 1024 * 1024;

async function createIsolatedTempRoot(t, prefix = 'acv-rsi-health-advisor-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writeAgedFile(absPath, sizeBytes, mtimeMs) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  const buf = crypto.randomBytes(sizeBytes);
  await fsp.writeFile(absPath, buf);
  if (Number.isFinite(mtimeMs)) {
    const dt = new Date(mtimeMs);
    await fsp.utimes(absPath, dt, dt);
  }
}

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

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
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
      return `${this._text}${this.children.map((c) => c.outerHTML).join('')}`;
    }

    set innerHTML(html) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = '';
      const raw = String(html ?? '');
      this._innerHTML = raw;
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
      if (this.parentElement) this.parentElement.removeChild(this);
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
          for (const fn of Array.from(set)) fn(ev);
        }
        if (stopped) break;
        cur = cur.parentElement;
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
      const groups = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (groups.some((g) => matchesCompound(child, g))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  function matchesSingle(el, token) {
    let rem = token.trim();
    if (!rem) return false;
    const tagMatch = rem.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[1].toUpperCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }
    while (rem.length > 0) {
      if (rem.startsWith('#')) {
        const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('.')) {
        const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
        if (!m || !el.classList.contains(m[1])) return false;
        rem = rem.slice(m[0].length);
        continue;
      }
      if (rem.startsWith('[')) {
        const closeIdx = rem.indexOf(']');
        if (closeIdx < 0) return false;
        const inner = rem.slice(1, closeIdx).trim();
        rem = rem.slice(closeIdx + 1);
        const am = inner.match(/^([a-zA-Z0-9_:-]+)(?:(\*=|=)"([^"]*)")?$/);
        if (!am) return false;
        const [, attrName, op, expected] = am;
        const actual = el.getAttribute(attrName);
        if (actual === null) return false;
        if (op === '=' && actual !== expected) return false;
        if (op === '*=' && !actual.includes(expected)) return false;
        continue;
      }
      return false;
    }
    return true;
  }

  function matchesCompound(el, selector) {
    const parts = selector.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return false;
    if (!matchesSingle(el, parts[parts.length - 1])) return false;
    let anc = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (anc && !matchesSingle(anc, parts[i])) anc = anc.parentElement;
      if (!anc) return false;
      anc = anc.parentElement;
    }
    return true;
  }

  const clipboardWrites = [];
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
    }
  };
  doc.documentElement = new MiniElement('html', doc);
  doc.head = new MiniElement('head', doc);
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    navigator: {
      clipboard: {
        writeText: async (txt) => {
          clipboardWrites.push(String(txt));
        }
      }
    }
  };
  return { document: doc, window: win, clipboardWrites };
}

test('1. buildStorageHealthReport 健康分级算法：healthy / moderate / bloated 三档判定、Top 3 巨型会话与重度附件识别', () => {
  // 1.1 空记录或轻量健康会话 -> healthy
  const emptyReport = storageStats.buildStorageHealthReport({});
  assert.equal(emptyReport.grade, 'healthy');
  assert.equal(emptyReport.hugeSessionCount, 0);
  assert.equal(emptyReport.heavyMediaSessionCount, 0);
  assert.ok(emptyReport.score >= 85);

  const healthyReport = storageStats.buildStorageHealthReport({
    sessions: [
      {
        conversationId: 'sess-light-1',
        title: '日常代码问答',
        totalBytes: 6 * MB,
        transcriptBytes: 2 * MB,
        mediaBytes: 3 * MB, // 50% (<60%) 且 <10MB -> 非重度附件
        tempSystemBytes: 0.5 * MB,
        artifactOtherBytes: 0.5 * MB,
        reclaimableBytes: 0.4 * MB,
        reclaimableFileCount: 2,
        fileCount: 10
      },
      {
        conversationId: 'sess-light-2',
        title: '单测修复',
        totalBytes: 15 * MB,
        transcriptBytes: 6 * MB,
        mediaBytes: 8 * MB, // <10MB -> 非重度附件
        tempSystemBytes: 0.5 * MB,
        artifactOtherBytes: 0.5 * MB,
        reclaimableBytes: 0,
        reclaimableFileCount: 0,
        fileCount: 8
      }
    ]
  });
  assert.equal(healthyReport.grade, 'healthy');
  assert.equal(healthyReport.hugeSessionCount, 0);
  assert.equal(healthyReport.heavyMediaSessionCount, 0);
  assert.equal(healthyReport.topSessions.length, 2);
  assert.equal(healthyReport.topSessions[0].conversationId, 'sess-light-2');

  // 1.2 存在重度媒体附件会话（>=60% 且 >=10MB）或单个超 50MB 会话 -> moderate
  const moderateReport = storageStats.buildStorageHealthReport({
    sessions: [
      {
        conversationId: 'sess-media-heavy',
        title: 'UI 走查截图集',
        totalBytes: 20 * MB,
        transcriptBytes: 3 * MB,
        mediaBytes: 14 * MB, // 70% (>=60%) 且 14MB (>=10MB) -> 命中重度附件
        tempSystemBytes: 2 * MB,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 1.5 * MB,
        reclaimableFileCount: 3,
        fileCount: 18
      },
      {
        conversationId: 'sess-media-below-ratio',
        title: '混合日志会话',
        totalBytes: 30 * MB,
        transcriptBytes: 15 * MB,
        mediaBytes: 12 * MB, // 40% (<60%) -> 不命中重度附件
        tempSystemBytes: 2 * MB,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 0,
        reclaimableFileCount: 0,
        fileCount: 12
      }
    ]
  });
  assert.equal(moderateReport.grade, 'moderate');
  assert.equal(moderateReport.heavyMediaSessionCount, 1);
  assert.equal(moderateReport.heavyMediaSessions[0].conversationId, 'sess-media-heavy');
  assert.equal(moderateReport.heavyMediaSessions[0].mediaSharePct, 70);

  // 1.3 多巨型会话 + 高额可回收临时空间 -> bloated，且精确提取 Top 3 巨型会话与建议项
  const bloatedReport = storageStats.buildStorageHealthReport({
    sessions: [
      { conversationId: 'huge-1', title: '4K 视频渲染流', totalBytes: 180 * MB, mediaBytes: 130 * MB, tempSystemBytes: 40 * MB, transcriptBytes: 8 * MB, artifactOtherBytes: 2 * MB, reclaimableBytes: 36 * MB, reclaimableFileCount: 15, fileCount: 60 },
      { conversationId: 'huge-2', title: '全库重构压测', totalBytes: 120 * MB, mediaBytes: 10 * MB, tempSystemBytes: 95 * MB, transcriptBytes: 12 * MB, artifactOtherBytes: 3 * MB, reclaimableBytes: 85 * MB, reclaimableFileCount: 42, fileCount: 90 },
      { conversationId: 'huge-3', title: '多代理编队巡检', totalBytes: 75 * MB, mediaBytes: 50 * MB, tempSystemBytes: 18 * MB, transcriptBytes: 5 * MB, artifactOtherBytes: 2 * MB, reclaimableBytes: 14 * MB, reclaimableFileCount: 9, fileCount: 35 },
      { conversationId: 'huge-4', title: '历史归档备份', totalBytes: 55 * MB, mediaBytes: 5 * MB, tempSystemBytes: 40 * MB, transcriptBytes: 8 * MB, artifactOtherBytes: 2 * MB, reclaimableBytes: 32 * MB, reclaimableFileCount: 11, fileCount: 25 },
      { conversationId: 'tiny-5', title: '短会话', totalBytes: 2 * MB, mediaBytes: 0, tempSystemBytes: 0, transcriptBytes: 2 * MB, artifactOtherBytes: 0, reclaimableBytes: 0, reclaimableFileCount: 0, fileCount: 2 }
    ]
  });

  assert.equal(bloatedReport.grade, 'bloated');
  assert.ok(bloatedReport.score <= 52);
  assert.equal(bloatedReport.hugeSessionCount, 4);
  assert.equal(bloatedReport.topHugeSessions.length, 3, 'Top 3 巨型会话应精确截取前 3 名');
  assert.deepEqual(
    bloatedReport.topHugeSessions.map((s) => s.conversationId),
    ['huge-1', 'huge-2', 'huge-3']
  );
  assert.deepEqual(
    bloatedReport.heavyMediaSessionIds,
    ['huge-1', 'huge-3'],
    'huge-1 (72.2%) 与 huge-3 (66.7%) 应被识别为重度附件会话'
  );
  assert.equal(bloatedReport.reclaimSummary.reclaimableBytes, (36 + 85 + 14 + 32) * MB);
  assert.equal(bloatedReport.reclaimSummary.reclaimableSessionCount, 4);

  const actionTypes = bloatedReport.recommendations.map((r) => r.actionType);
  assert.ok(actionTypes.includes('reclaim_temp_logs'));
  assert.ok(actionTypes.includes('filter_huge_sessions'));
  assert.ok(actionTypes.includes('inspect_heavy_media'));
  assert.ok(actionTypes.includes('export_markdown_report'));

  // Markdown 双语体检摘要生成与零 Emoji 守卫
  assert.match(bloatedReport.markdownSummary, /# 会话存储与空间膨胀体检摘要/);
  assert.match(bloatedReport.markdownSummary, /4K 视频渲染流/);
  assert.equal(FORBIDDEN_EMOJI_RE.test(bloatedReport.markdownSummary), false);

  const enMd = storageStats.formatStorageHealthMarkdown(bloatedReport, { lang: 'en' });
  assert.match(enMd, /# Session Storage & Bloat Health Summary/);
  assert.match(enMd, /Health Grade: Bloated/);
  assert.equal(FORBIDDEN_EMOJI_RE.test(enMd), false);
});

test('2. scanAllSessionsStorage 真实磁盘扫描自动附带 healthReport 并保持既有字段 100% 向后兼容', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t);
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 24, 9, 0, 0);
  const oldMtime = nowMs - 7 * 24 * 60 * 60 * 1000;

  // 使用自定义较低阈值验证真实磁盘扫描 -> healthReport 完整链路（避免测试写入数百 MB 临时文件）
  const sessBig = 'conv-disk-big';
  const sessMedia = 'conv-disk-media';
  await writeAgedFile(path.join(appDataDir, 'brain', sessBig, 'transcript.jsonl'), 64 * 1024, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', sessBig, '.system_generated', 'steps', '1', 'output.txt'), 240 * 1024, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', sessMedia, 'transcript.jsonl'), 20 * 1024, oldMtime);
  await writeAgedFile(path.join(appDataDir, 'brain', sessMedia, '.user_uploaded', 'shot.png'), 120 * 1024, oldMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const scanRes = await scanner.scanAllSessionsStorage({
    nowMs,
    minAgeDays: 3,
    hugeSessionThresholdBytes: 200 * 1024,
    heavyMediaMinBytes: 80 * 1024,
    heavyMediaRatioThreshold: 0.6
  });

  assert.equal(scanRes.ok, true);
  assert.ok(scanRes.totals && Array.isArray(scanRes.sessions) && scanRes.sessionById);
  assert.ok(scanRes.healthReport, 'scanAllSessionsStorage 必须返回 healthReport 字段');
  assert.equal(scanRes.healthReport.hugeSessionCount, 1);
  assert.equal(scanRes.healthReport.topHugeSessions[0].conversationId, sessBig);
  assert.equal(scanRes.healthReport.heavyMediaSessionCount, 1);
  assert.equal(scanRes.healthReport.heavyMediaSessions[0].conversationId, sessMedia);
  assert.equal(scanRes.healthReport.reclaimSummary.reclaimableBytes, 240 * 1024);
});

test('3. 存储清理中心 UI：空间健康快诊横条、仅看巨型会话 (>50MB) 过滤芯片、复制体检摘要与 UI 规范红线', async () => {
  // 3.1 静态 CSS 红线校验：全部 font-weight <= 500，输入框 :focus 无强调色边框，过渡仅用 transform/opacity，零彩色 Emoji
  const css = storageUi.buildSessionStorageCss();
  assert.equal(FORBIDDEN_EMOJI_RE.test(css), false, 'CSS 严禁含彩色 Emoji 或变体选择符');
  const weightMatches = [...css.matchAll(/font-weight\s*:\s*([^;}\n]+)/gi)];
  assert.ok(weightMatches.length > 0);
  for (const wm of weightMatches) {
    const rawVal = wm[1].trim().toLowerCase();
    assert.notEqual(rawVal, 'bold', `严禁使用 font-weight: bold (${wm[0]})`);
    assert.notEqual(rawVal, 'bolder', `严禁使用 font-weight: bolder (${wm[0]})`);
    const num = Number(rawVal);
    if (Number.isFinite(num)) {
      assert.ok(num <= 500, `font-weight 必须 <= 500，实际发现 ${num}`);
    }
  }
  assert.match(css, /\.ag-scc-search-input:focus[\s\S]*?outline:\s*none/, '搜索输入框 :focus 必须禁用外框');
  assert.match(css, /\.ag-scc-chip-btn\s*\{[\s\S]*?transition:\s*transform 120ms ease,\s*opacity 120ms ease;/, '快诊芯片动效仅限 transform 与 opacity');

  // 3.2 挂载模态窗并测试快诊横条、巨型会话过滤与复制体检摘要
  const { document: doc, window: win, clipboardWrites } = createMiniDom();
  const copiedPayloads = [];

  let snapshot = {
    sessions: [
      {
        conversationId: 'sess-normal',
        title: '常规轻量会话',
        totalBytes: 8 * MB,
        transcriptBytes: 5 * MB,
        mediaBytes: 1 * MB,
        tempSystemBytes: 1 * MB,
        artifactOtherBytes: 1 * MB,
        reclaimableBytes: 0,
        fileCount: 6
      },
      {
        conversationId: 'sess-huge-media',
        title: '设计稿多图评审',
        totalBytes: 80 * MB,
        transcriptBytes: 6 * MB,
        mediaBytes: 60 * MB, // 75% >= 60% 且 >= 10MB -> 重度附件 + 巨型会话
        tempSystemBytes: 10 * MB,
        artifactOtherBytes: 4 * MB,
        reclaimableBytes: 8 * MB,
        fileCount: 32
      },
      {
        conversationId: 'sess-huge-logs',
        title: '长时编译日志追踪',
        totalBytes: 96 * MB,
        transcriptBytes: 10 * MB,
        mediaBytes: 4 * MB,
        tempSystemBytes: 80 * MB,
        artifactOtherBytes: 2 * MB,
        reclaimableBytes: 76 * MB,
        fileCount: 54
      }
    ]
  };

  const ctrl = storageUi.createSessionStorageUiController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'dark',
    initialSnapshot: snapshot,
    onCopyHealthReport: (md, report) => {
      copiedPayloads.push({ md, grade: report.grade });
    }
  });

  ctrl.start();
  ctrl.openCleanupCenter({ refreshOnOpen: false });

  const modal = doc.getElementById('ag-storage-cleanup-modal');
  assert.ok(modal, '应打开存储清理中心模态窗');
  assert.equal(FORBIDDEN_EMOJI_RE.test(modal.outerHTML), false, '模态窗 DOM 不得包含彩色 Emoji');

  const healthBar = doc.getElementById('ag-scc-health-advisor-bar');
  const gradeBadge = doc.getElementById('ag-scc-health-grade-badge');
  assert.ok(healthBar && gradeBadge, '应渲染空间健康快诊横条与分级徽章');
  // 总占用 184MB (>=150MB) + 巨型会话 2 个 + 可回收 84MB (>=80MB) -> bloated
  assert.equal(healthBar.getAttribute('data-health-grade'), 'bloated');
  assert.equal(gradeBadge.textContent, '空间膨胀');

  // 重度媒体附件会话行应带重度附件标识
  const heavyPills = modal.querySelectorAll('[data-ag-heavy-media="true"]');
  assert.equal(heavyPills.length, 1);
  assert.match(heavyPills[0].textContent, /75%/);

  // 点击「仅看巨型会话 (>50MB)」快捷过滤芯片
  const hugeChip = doc.getElementById('ag-scc-filter-huge-chip');
  assert.ok(hugeChip);
  assert.equal(hugeChip.getAttribute('data-active'), 'false');
  assert.match(hugeChip.textContent, /2/);

  hugeChip.click();
  const activeHugeChip = doc.getElementById('ag-scc-filter-huge-chip');
  assert.equal(activeHugeChip.getAttribute('data-active'), 'true');
  assert.equal(activeHugeChip.getAttribute('aria-pressed'), 'true');

  const filteredIds = doc.getElementById('ag-storage-cleanup-modal')
    .querySelectorAll('.ag-scc-row')
    .map((r) => r.getAttribute('data-session-row-id'));
  assert.deepEqual(filteredIds, ['sess-huge-logs', 'sess-huge-media'], '开启巨型过滤后应仅展示 >50MB 会话并按总占用降序');

  // 再次点击关闭巨型会话过滤，恢复全部 3 个会话
  activeHugeChip.click();
  assert.equal(
    doc.getElementById('ag-storage-cleanup-modal').querySelectorAll('.ag-scc-row').length,
    3
  );

  // 点击「复制体检摘要」芯片按钮
  const copyBtn = doc.getElementById('ag-scc-copy-health-btn');
  assert.ok(copyBtn);
  copyBtn.click();

  assert.equal(copiedPayloads.length, 1);
  assert.equal(copiedPayloads[0].grade, 'bloated');
  assert.match(copiedPayloads[0].md, /# 会话存储与空间膨胀体检摘要/);
  assert.match(copiedPayloads[0].md, /长时编译日志追踪/);
  assert.equal(clipboardWrites.length, 1);
  assert.equal(ctrl.getLastCopiedHealthMarkdown(), copiedPayloads[0].md);
  assert.equal(doc.getElementById('ag-scc-copy-health-btn').getAttribute('data-copied'), 'true');

  // 切换英文语言：验证全量文案走国际化映射，无残留裸中文 UI 标签
  ctrl.setLang('en');
  assert.equal(doc.getElementById('ag-scc-health-grade-badge').textContent, 'Bloated');
  assert.match(doc.getElementById('ag-scc-filter-huge-chip').textContent, /Huge Only \(>50MB\)/);

  ctrl.dispose();
});
