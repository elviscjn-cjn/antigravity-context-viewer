'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const searchLib = require('../lib/meter-session-search-index');
const {
  createSessionSearchIndex,
  createTagStore,
  discoverTranscriptJobs,
  parseKeywordQuery,
  normalizeQuerySpec,
  resolveTimeRange,
  startOfLocalDay,
  extractCjkBigrams,
  extractWordTokens,
  buildSnippet,
  truncateIndexText,
  normalizeTag,
  normalizeTagList,
  resolveCodeBlockExtension,
  openCodeBlockWithDefaultEditor,
  isTestModeForExternalOpen,
  resolveDefaultStateDir
} = searchLib;

const rendererMod = require('../src/renderer/command-palette-and-nav');

const DAY_MS = 24 * 60 * 60 * 1000;
const ROOT_DIR = path.resolve(__dirname, '..');

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function writeTranscript(rootDir, cascadeId, steps, options = {}) {
  const relDir = options.flat
    ? path.join('brain', cascadeId)
    : path.join('brain', cascadeId, '.system_generated', 'logs');
  const dir = path.join(rootDir, relDir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'transcript.jsonl');
  const lines = steps.map((step) => (typeof step === 'string' ? step : JSON.stringify(step)));
  fs.writeFileSync(filePath, lines.join('\n') + (options.noTrailingNewline ? '' : '\n'), 'utf8');
  return filePath;
}

function userStep(stepIndex, content, createdAt) {
  return { type: 'USER_INPUT', step_index: stepIndex, created_at: createdAt, content };
}

function assistantStep(stepIndex, content, createdAt, extra = {}) {
  return { type: 'PLANNER_RESPONSE', step_index: stepIndex, created_at: createdAt, content, model: 'test-model', ...extra };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(String(key)) ? map.get(String(key)) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

// ---------------------------------------------------------------------------
// 轻量 DOM 模拟，覆盖本模块使用的 createElement / 事件冒泡 / 属性选择器
// ---------------------------------------------------------------------------

function createFakeDom() {
  function parseAttrSelector(selector) {
    const m = String(selector).match(/^\[([A-Za-z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
    if (!m) return null;
    return { name: m[1], value: m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]) };
  }

  function matchesSimple(el, selector) {
    const sel = String(selector || '').trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) {
      const classes = String(el.className || '').split(/\s+/).filter(Boolean);
      return classes.includes(sel.slice(1));
    }
    if (sel.startsWith('[')) {
      const attr = parseAttrSelector(sel);
      if (!attr) return false;
      const val = el.getAttribute(attr.name);
      if (val == null) return false;
      return attr.value === undefined ? true : val === attr.value;
    }
    return String(el.tagName || '').toUpperCase() === sel.toUpperCase();
  }

  class FakeElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.id = '';
      this.className = '';
      this.type = '';
      this.hidden = false;
      this.value = '';
      this.href = '';
      this.download = '';
      this._innerHTML = '';
      this._textContent = '';
      this.style = {};
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
    }

    get parentElement() {
      return this.parentNode;
    }

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      if (idx < 0 || idx + 1 >= this.parentNode.children.length) return null;
      return this.parentNode.children[idx + 1];
    }

    get nextElementSibling() {
      return this.nextSibling;
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(value) {
      this._innerHTML = String(value == null ? '' : value);
    }

    get textContent() {
      return this._textContent;
    }

    set textContent(value) {
      this._textContent = String(value == null ? '' : value);
    }

    setAttribute(name, value) {
      const key = String(name);
      const val = String(value);
      this.attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'type') this.type = val;
      if (key === 'value') this.value = val;
    }

    getAttribute(name) {
      const key = String(name);
      if (this.attrs.has(key)) return this.attrs.get(key);
      if (key === 'id' && this.id) return this.id;
      if (key === 'class') return this.className;
      return null;
    }

    removeAttribute(name) {
      this.attrs.delete(String(name));
    }

    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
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

    dispatchEvent(event) {
      const evt = event || {};
      evt.target = evt.target || this;
      if (typeof evt.preventDefault !== 'function') evt.preventDefault = () => { evt.defaultPrevented = true; };
      if (typeof evt.stopPropagation !== 'function') evt.stopPropagation = () => { evt.propagationStopped = true; };
      let cur = this;
      while (cur) {
        const fns = cur.listeners.get(evt.type) || [];
        for (const fn of fns.slice()) fn(evt);
        if (evt.propagationStopped) break;
        cur = cur.parentNode;
      }
      return evt;
    }

    click() {
      return this.dispatchEvent({ type: 'click' });
    }

    focus() {
      this.focused = true;
    }

    matches(selector) {
      const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((part) => matchesSimple(this, part));
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const parts = String(selector).split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((part) => matchesSimple(ch, part))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const doc = {
    head: null,
    body: null,
    documentElement: null,
    listeners: new Map(),
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body) || find(doc.documentElement);
    },
    querySelectorAll(selector) {
      return doc.body ? doc.body.querySelectorAll(selector) : [];
    },
    querySelector(selector) {
      return doc.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, []);
      doc.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = doc.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchKeyDown(event) {
      const evt = { type: 'keydown', ...event };
      if (typeof evt.preventDefault !== 'function') evt.preventDefault = () => { evt.defaultPrevented = true; };
      if (typeof evt.stopPropagation !== 'function') evt.stopPropagation = () => { evt.propagationStopped = true; };
      const fns = doc.listeners.get('keydown') || [];
      for (const fn of fns.slice()) fn(evt);
      return evt;
    }
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, FakeElement };
}

function makeKeyEvent(overrides = {}) {
  return {
    type: 'keydown',
    key: '',
    code: '',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
    ...overrides
  };
}

// ===========================================================================
// 1. 后端：中文二元 bigram + 精确子串双引擎、英文词元索引与高亮片段
// ===========================================================================

test('后端检索：中文句子与罕见词双引擎、英文词元增量索引、多词 AND / 精确短语与带上下提高亮片段', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-search-cjk-');
  const t1 = '2026-12-23T08:00:00.000Z';
  const t2 = '2026-12-23T08:05:00.000Z';

  writeTranscript(rootDir, 'cn-session-1', [
    userStep(0, '<USER_REQUEST>请帮我排查中文分词与罕见词麒麟芯片检索的延迟问题</USER_REQUEST>', t1),
    assistantStep(1, '排查记录开始：这是一段足够长的上下文用于验证片段截断，已定位到中文二元 bigram 与 rareTokenXYZ 的倒排索引匹配路径，麒麟芯片 命中正常，后续继续观察内存与延迟曲线变化，并且将补充更多关于索引构建与查询性能的背景说明文字。', t2),
    userStep(2, '再检查 rareTokenXYZ 与内存占用情况', t2),
    assistantStep(3, 'rareTokenXYZ 仅出现在索引词表末尾，未阻塞主线程。', t2)
  ]);
  writeTranscript(rootDir, 'en-session-2', [
    userStep(0, 'tune rareTokenXYZ tokenizer and renderer performance', t1),
    assistantStep(1, 'the rareTokenXYZ token appears once in this transcript', t2)
  ]);
  writeTranscript(rootDir, 'unrelated-3', [
    userStep(0, '今天天气不错适合出门散步', t1),
    assistantStep(1, '阳光很好微风不燥', t2)
  ]);
  writeTranscript(rootDir, 'near-miss-4', [
    userStep(0, '麒麟 与 芯片 分开出现时不应命中连续短语', t1),
    assistantStep(1, '中间插入其他词后二元候选应被精确子串校验拒绝', t2)
  ]);

  const index = createSessionSearchIndex({ appDataDirs: [rootDir], stateDir: path.join(rootDir, 'state') });
  const summary = await index.indexAll();
  assert.equal(summary.totalJobs, 4);
  assert.equal(summary.full, 4);
  const stats = index.getStats();
  assert.equal(stats.sessionCount, 4);
  assert.ok(stats.messageCount >= 10);

  const cnResult = index.searchSessions({ keyword: '麒麟芯片' });
  assert.equal(cnResult.ok, true);
  assert.equal(cnResult.total, 1, '连续中文短语只应命中真正包含该子串的会话');
  const cnSession = cnResult.results[0];
  assert.equal(cnSession.cascadeId, 'cn-session-1');
  assert.ok(cnSession.messageHits.length >= 1);
  const hit = cnSession.messageHits.find((item) => item.stepIndex === 1);
  assert.ok(hit, '应命中助手消息楼层 stepIndex=1');
  assert.equal(hit.role, 'assistant');
  assert.equal(hit.turnIndex, 1);
  assert.ok(hit.snippet.text.includes('麒麟芯片'));
  assert.ok(hit.snippet.highlights.length >= 1);
  const highlight = hit.snippet.highlights[0];
  assert.equal(hit.snippet.text.slice(highlight.start, highlight.end), '麒麟芯片');
  assert.ok(hit.snippet.hasMoreBefore || hit.snippet.hasMoreAfter, '片段应标记前后仍有截断上下文');
  assert.ok(cnSession.score > 0);

  const rareResult = index.searchSessions({ keyword: 'rareTokenXYZ' });
  assert.deepEqual(rareResult.results.map((r) => r.cascadeId).sort(), ['cn-session-1', 'en-session-2']);
  const enSession = rareResult.results.find((r) => r.cascadeId === 'en-session-2');
  const enUserHit = enSession.messageHits.find((item) => item.role === 'user' && item.stepIndex === 0);
  assert.ok(enUserHit);
  assert.ok(enUserHit.snippet.text.includes('rareTokenXYZ'));
  assert.equal(enUserHit.snippet.text.slice(enUserHit.snippet.highlights[0].start, enUserHit.snippet.highlights[0].end), 'rareTokenXYZ');

  const multiWord = index.searchSessions({ keyword: 'rareTokenXYZ renderer' });
  assert.deepEqual(multiWord.results.map((r) => r.cascadeId), ['en-session-2']);

  const phrase = index.searchSessions({ keyword: '"rareTokenXYZ tokenizer"' });
  assert.deepEqual(phrase.results.map((r) => r.cascadeId), ['en-session-2']);

  const chinesePhrase = index.searchSessions({ keyword: '"索引词表末尾"' });
  assert.deepEqual(chinesePhrase.results.map((r) => r.cascadeId), ['cn-session-1']);

  const titleSearch = index.searchSessions({ keyword: 'tune' });
  assert.ok(titleSearch.results.some((r) => r.cascadeId === 'en-session-2' && r.titleSnippet));

  const invalid = index.searchSessions({ keyword: 'x', timeRange: 'last-century' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, 'INVALID_TIME_RANGE');
});

test('后端纯函数：中文 bigram、英文词元、短语解析、片段合并与消息截断', () => {
  assert.deepEqual([...extractCjkBigrams('中文检索')].sort(), ['中文', '文检', '检索'].sort());
  assert.deepEqual([...extractCjkBigrams('A')], []);
  assert.ok(extractWordTokens('RareTokenXYZ 中文 token_name-2').has('raretokenxyz'));
  assert.ok(extractWordTokens('RareTokenXYZ 中文 token_name-2').has('token_name'));
  assert.ok(!extractWordTokens('中文').has('中文'));

  const parsed = parseKeywordQuery('alpha "exact phrase" #BugFix #发布 project:ContextViewer 项目：AlphaTool');
  assert.deepEqual(parsed.phrases, ['exact phrase']);
  assert.deepEqual(parsed.tags.sort(), ['bugfix', '发布'].sort());
  assert.deepEqual(parsed.words, ['alpha']);
  assert.deepEqual(parsed.projectFilters, ['contextviewer', 'alphatool']);

  const normalized = normalizeQuerySpec({ keyword: 'foo #tag1', tags: ['#tag2', 'tag1'], project: 'Alpha', limit: 5, offset: 2, now: 1700000000000 });
  assert.deepEqual(normalized.tags.sort(), ['tag1', 'tag2'].sort());
  assert.equal(normalized.limit, 5);
  assert.equal(normalized.offset, 2);
  assert.ok(normalized.projectFilters.includes('alpha'));

  const snippet = buildSnippet('前面文字 Alpha 混合 beta 后面文字', ['alpha', 'beta'], { contextRadius: 4 });
  assert.ok(snippet.text.includes('Alpha'));
  assert.ok(snippet.highlights.length >= 1);
  assert.ok(snippet.highlights.every((h) => h.end > h.start && h.end <= snippet.text.length));

  const longText = 'x'.repeat(30) + '尾';
  const truncated = truncateIndexText(longText, 10);
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.text.length, 10);

  assert.equal(normalizeTag('#BugFix '), 'bugfix');
  assert.equal(normalizeTag(' 中文 标签 '), '中文-标签');
  assert.deepEqual(normalizeTagList(['#A', 'a', 'B bug', '']), ['a', 'b-bug']);
});

// ===========================================================================
// 2. 四维组合查询与 #tag 标签存储
// ===========================================================================

test('#tag 标签存储持久化、词频云与增删改查', (t) => {
  const stateDir = makeTmpDir(t, 'acv-search-tags-');
  let now = 1700000000000;
  const store = createTagStore({ stateDir, now: () => now });

  assert.deepEqual(store.listTags('c1'), []);
  const addA = store.addTag('c1', '#Release');
  assert.equal(addA.ok, true);
  assert.equal(addA.changed, true);
  assert.deepEqual(addA.tags, ['release']);
  const dup = store.addTag('c1', 'release');
  assert.equal(dup.changed, false);
  store.addTag('c1', 'urgent');
  store.addTag('c2', '#release');
  store.addTag('c3', '发布');
  store.addTag('c4', '发布');
  store.addTag('c4', 'release');

  const filePath = path.join(stateDir, 'session_user_tags_v1.json');
  assert.ok(fs.existsSync(filePath), '标签应持久化到 session_user_tags_v1.json');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.deepEqual(raw.tagsBySession.c1, ['release', 'urgent']);

  const cloud = store.getTagCloud();
  assert.equal(cloud.totalSessions, 4);
  assert.equal(cloud.distinctTags, 3);
  assert.equal(cloud.cloud.find((item) => item.tag === 'release').count, 3);
  assert.equal(cloud.cloud.find((item) => item.tag === '发布').count, 2);
  assert.equal(cloud.cloud[0].tag, 'release');

  const reloaded = createTagStore({ stateDir });
  assert.deepEqual(reloaded.listTags('c1'), ['release', 'urgent']);

  const removed = store.removeTag('c1', 'URGENT');
  assert.equal(removed.removed, true);
  assert.deepEqual(removed.tags, ['release']);

  const renamed = store.renameTag('发布', '重磅');
  assert.equal(renamed.affected, 2);
  assert.deepEqual(store.listTags('c3'), ['重磅']);
  assert.deepEqual(store.listTags('c4'), ['重磅', 'release']);

  const setRes = store.setTags('c2', ['#release', 'urgent', 'release']);
  assert.deepEqual(setRes.tags, ['release', 'urgent']);
  store.deleteSession('c4');
  assert.deepEqual(store.listTags('c4'), []);

  fs.writeFileSync(filePath, '{ broken json', 'utf8');
  const fresh = createTagStore({ stateDir });
  assert.deepEqual(fresh.listTags('c1'), []);
  assert.equal(fresh.getTagCloud().distinctTags, 0);
  now += 1000;
});

test('四维组合过滤：#tag + 关键词 + 项目 + 时间范围（今日/近 7 天/近 30 天/自定义）', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-search-4d-');
  const now = Date.parse('2026-12-24T10:00:00.000Z');
  const iso = (ms) => new Date(ms).toISOString();
  const todayStart = startOfLocalDay(now);

  writeTranscript(rootDir, 'alpha-1', [
    userStep(0, '发布前检查 hotfix 分支与回归测试', iso(now - 1 * DAY_MS)),
    assistantStep(1, 'hotfix 分支已验证通过', iso(now - 1 * DAY_MS + 60000))
  ]);
  writeTranscript(rootDir, 'alpha-2', [
    userStep(0, 'hotfix 历史复盘记录', iso(now - 10 * DAY_MS)),
    assistantStep(1, '旧的 hotfix 流程经验', iso(now - 10 * DAY_MS + 60000))
  ]);
  writeTranscript(rootDir, 'beta-1', [
    userStep(0, 'Beta 项目的 hotfix 流程说明', iso(now - 2 * DAY_MS))
  ]);
  writeTranscript(rootDir, 'alpha-3', [
    userStep(0, 'hotfix 今天立即处理', iso(todayStart + 30 * 60 * 1000)),
    assistantStep(1, '今天已安排 hotfix 处理', iso(todayStart + 31 * 60 * 1000))
  ]);

  const stateDir = path.join(rootDir, 'state');
  const index = createSessionSearchIndex({
    appDataDirs: [rootDir],
    stateDir,
    metadata: {
      'alpha-1': { title: 'Alpha 发布计划', projectName: 'AlphaProject', projectPath: 'D:/work/AlphaProject' },
      'alpha-2': { title: 'Alpha 复盘', projectName: 'AlphaProject', projectPath: 'D:/work/AlphaProject' },
      'beta-1': { title: 'Beta 发布计划', projectName: 'BetaProject', projectPath: 'D:/work/BetaProject' },
      'alpha-3': { title: 'Alpha 今日任务', projectName: 'AlphaProject', projectPath: 'D:/work/AlphaProject' }
    }
  });
  await index.indexAll();

  index.addTag('alpha-1', 'release');
  index.addTag('alpha-1', 'urgent');
  index.addTag('alpha-2', '#release');
  index.addTag('beta-1', 'release');
  index.addTag('alpha-3', 'urgent');

  // 内联 #tag 解析 + 关键词
  const inlineTag = index.searchSessions({ keyword: 'hotfix #urgent', now });
  assert.deepEqual(inlineTag.results.map((r) => r.cascadeId).sort(), ['alpha-1', 'alpha-3']);
  assert.ok(inlineTag.query.tags.includes('urgent'));

  // 标签 + 关键词 + 项目 + 近 30 天
  const fourD = index.searchSessions({
    keyword: 'hotfix',
    tags: ['release'],
    project: 'AlphaProject',
    timeRange: '30d',
    now
  });
  assert.equal(fourD.ok, true);
  assert.deepEqual(fourD.results.map((r) => r.cascadeId).sort(), ['alpha-1', 'alpha-2']);

  // 时间范围收窄为近 7 天
  const sevenDays = index.searchSessions({
    keyword: 'hotfix',
    tags: ['release'],
    project: 'AlphaProject',
    timeRange: '7d',
    now
  });
  assert.deepEqual(sevenDays.results.map((r) => r.cascadeId), ['alpha-1']);

  // 自定义起止时间戳命中 10 天前的会话
  const custom = index.searchSessions({
    keyword: 'hotfix',
    project: 'AlphaProject',
    timeRange: { start: now - 15 * DAY_MS, end: now - 5 * DAY_MS },
    now
  });
  assert.deepEqual(custom.results.map((r) => r.cascadeId), ['alpha-2']);

  // 今日范围命中今天写入的会话
  const today = index.searchSessions({ keyword: 'hotfix', timeRange: 'today', now });
  assert.deepEqual(today.results.map((r) => r.cascadeId), ['alpha-3']);

  // 项目路径过滤（Beta）
  const beta = index.searchSessions({
    keyword: 'hotfix',
    tags: ['release'],
    project: 'D:/work/BetaProject',
    now
  });
  assert.deepEqual(beta.results.map((r) => r.cascadeId), ['beta-1']);

  // 内联 project: 过滤 + 无关键词时按标签与时间返回会话
  const inlineProject = index.searchSessions({ keyword: 'project:BetaProject', now });
  assert.deepEqual(inlineProject.results.map((r) => r.cascadeId), ['beta-1']);

  const tagOnly = index.searchSessions({ tags: ['release'], now });
  assert.deepEqual(tagOnly.results.map((r) => r.cascadeId).sort(), ['alpha-1', 'alpha-2', 'beta-1']);
  const topResult = tagOnly.results[0];
  assert.ok(topResult.tags.includes('release'));
  assert.ok(Array.isArray(topResult.messageHits));
  assert.equal(tagOnly.results.every((r) => r.messageHits.length === 0), true);

  // 时间范围规格解析校验
  assert.equal(resolveTimeRange('today', now).range.preset, 'today');
  assert.equal(resolveTimeRange({ start: now - 1000, end: now }, now).range.preset, 'custom');
  assert.equal(resolveTimeRange('bad-range', now).valid, false);
  assert.equal(resolveTimeRange({ start: 100, end: 50 }, now).valid, false);
});

// ===========================================================================
// 3. 增量 mtime 索引刷新、超大行保护与尾部半行续读
// ===========================================================================

test('增量 mtime / size 索引刷新：未变更复用缓存，追加写入仅解析新增完整行，重写回退全量重建', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-search-incr-');
  const transcriptPath = writeTranscript(rootDir, 'inc-1', [
    userStep(0, '第一条消息 初始关键词 旧索引', '2026-12-20T01:00:00.000Z'),
    assistantStep(1, '第一条回复 初始关键词 已归档', '2026-12-20T01:01:00.000Z')
  ]);
  const index = createSessionSearchIndex({ appDataDirs: [rootDir], stateDir: path.join(rootDir, 'state') });

  const first = await index.indexAll();
  assert.equal(first.full, 1);
  assert.equal(first.sessions[0].messageCount, 2);
  assert.equal(first.sessions[0].mode, 'full');
  assert.equal(index.getSession('inc-1').lastIndexMode, 'full');

  const second = await index.indexAll();
  assert.equal(second.reused, 1);
  assert.equal(second.sessions[0].mode, 'reused');
  assert.equal(second.sessions[0].messageCount, 2);

  // 追加两条完整消息
  const extra1 = userStep(2, '追加提问 新增增量词条 首次出现', '2026-12-21T02:00:00.000Z');
  const extra2 = assistantStep(3, '追加回复 新增增量词条 再次命中', '2026-12-21T02:01:00.000Z');
  fs.appendFileSync(transcriptPath, JSON.stringify(extra1) + '\n' + JSON.stringify(extra2) + '\n', 'utf8');
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(transcriptPath, future, future);

  const third = await index.indexAll();
  assert.equal(third.append, 1);
  assert.equal(third.sessions[0].mode, 'append');
  assert.equal(third.sessions[0].messageCount, 4);
  assert.equal(index.getSession('inc-1').lastIndexMode, 'append');

  const afterAppend = index.searchSessions({ keyword: '新增增量词条' });
  assert.equal(afterAppend.total, 1);
  const hitSteps = afterAppend.results[0].messageHits.map((h) => h.stepIndex).sort((a, b) => a - b);
  assert.deepEqual(hitSteps, [2, 3]);
  const userHit = afterAppend.results[0].messageHits.find((h) => h.stepIndex === 2);
  assert.equal(userHit.turnIndex, 2);
  // 旧消息仍在索引中可检索
  assert.equal(index.searchSessions({ keyword: '初始关键词' }).total, 1);

  // 追加半行（无换行符）时保持读取游标，不解析半截 JSON
  const partialJson = JSON.stringify(userStep(4, '半行消息 尚未完成', '2026-12-22T03:00:00.000Z'));
  const half = partialJson.slice(0, Math.floor(partialJson.length / 2));
  fs.appendFileSync(transcriptPath, half, 'utf8');
  const fourth = await index.indexAll();
  assert.equal(fourth.sessions[0].mode, 'append');
  assert.equal(fourth.sessions[0].messageCount, 4);
  assert.equal(index.getSession('inc-1').fileSize, fs.statSync(transcriptPath).size - Buffer.byteLength(half, 'utf8'));

  fs.appendFileSync(transcriptPath, partialJson.slice(half.length) + '\n', 'utf8');
  const fifth = await index.indexAll();
  assert.equal(fifth.sessions[0].mode, 'append');
  assert.equal(fifth.sessions[0].messageCount, 5);
  assert.equal(index.getSession('inc-1').fileSize, fs.statSync(transcriptPath).size);
  const afterComplete = index.searchSessions({ keyword: '半行消息' });
  assert.equal(afterComplete.total, 1);
  assert.equal(afterComplete.results[0].messageHits[0].stepIndex, 4);

  // 文件被重写（大小回退）时回退全量重建，旧关键词不再命中
  writeTranscript(rootDir, 'inc-1', [
    userStep(0, '完全重写后的会话 全新关键词 Omega', '2026-12-23T04:00:00.000Z')
  ]);
  const sixth = await index.indexAll();
  assert.equal(sixth.full, 1);
  assert.equal(sixth.sessions[0].messageCount, 1);
  assert.equal(index.searchSessions({ keyword: '新增增量词条' }).total, 0);
  assert.equal(index.searchSessions({ keyword: 'Omega' }).total, 1);
});

test('超大行跳过、消息截断与索引统计', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-search-bigline-');
  const hugeContent = '巨大工具输出'.repeat(4000);
  const longMessage = '甲乙丙丁'.repeat(40) + '尾部独特词';
  const transcriptPath = writeTranscript(rootDir, 'big-1', [
    userStep(0, '正常短消息 BeforeBig', '2026-12-20T01:00:00.000Z'),
    assistantStep(1, hugeContent, '2026-12-20T01:01:00.000Z'),
    userStep(2, longMessage, '2026-12-20T01:02:00.000Z'),
    assistantStep(3, '正常短消息 AfterBig', '2026-12-20T01:03:00.000Z')
  ]);
  assert.ok(fs.statSync(transcriptPath).size > 4096);

  const index = createSessionSearchIndex({
    appDataDirs: [rootDir],
    stateDir: path.join(rootDir, 'state'),
    maxLineBytes: 2048,
    maxMessageChars: 60
  });
  const summary = await index.indexAll();
  assert.equal(summary.sessions[0].skippedHugeLines, 1);
  const session = index.getSession('big-1');
  assert.equal(session.skippedHugeLines, 1);
  assert.equal(session.messageCount, 3, '超大行被跳过，其余消息正常索引');
  assert.ok(session.truncatedMessages >= 1);

  const before = index.searchSessions({ keyword: 'BeforeBig' });
  assert.equal(before.total, 1);
  const after = index.searchSessions({ keyword: 'AfterBig' });
  assert.equal(after.total, 1);

  const truncatedSearch = index.searchSessions({ keyword: '尾部独特词' });
  assert.equal(truncatedSearch.total, 0, '超出截断上限的尾部内容不参与索引');
  const headSearch = index.searchSessions({ keyword: '甲乙丙丁' });
  assert.equal(headSearch.total, 1);
  const hit = headSearch.results[0].messageHits[0];
  assert.equal(hit.truncated, true);
  assert.ok(hit.snippet.text.length <= 61);

  const messages = index.getSessionMessages('big-1');
  assert.equal(messages.length, 3);
  assert.equal(messages.find((m) => m.stepIndex === 2).text.length, 60);
});

// ===========================================================================
// 4. 前端：Ctrl+K 命令面板、命令过滤与搜索联动
// ===========================================================================

test('前端导出契约、命令过滤与 Ctrl+K 面板交互', (t) => {
  assert.equal(globalThis.__AGCommandPaletteAndNav, rendererMod);
  assert.equal(globalThis.AGCommandPaletteAndNav, rendererMod);
  assert.equal(typeof rendererMod.createCommandPaletteAndNavController, 'function');
  assert.equal(typeof rendererMod.buildCommandPaletteAndNavCss, 'function');

  const allCommands = rendererMod.filterCommands('', { lang: 'zh-CN' });
  const ids = allCommands.map((c) => c.id);
  for (const required of [
    'mode.toggle',
    'theme.cycle',
    'theme.dark',
    'theme.light',
    'theme.system',
    'storage.cleanup',
    'session.batchManage',
    'session.export.md',
    'session.export.html',
    'session.export.json',
    'community.open',
    'context.summary',
    'nav.prevQuestion',
    'nav.nextQuestion',
    'bookmarks.toggle',
    'bookmarks.list',
    'shortcuts.customize'
  ]) {
    assert.ok(ids.includes(required), `命令面板应内置 ${required}`);
  }

  assert.equal(rendererMod.filterCommands('mode')[0].id, 'mode.toggle');
  assert.deepEqual(rendererMod.filterCommands('>export json').map((c) => c.id), ['session.export.json']);
  assert.ok(rendererMod.filterCommands('快捷键').some((c) => c.id === 'shortcuts.customize'));
  const enTheme = rendererMod.filterCommands('theme', { lang: 'en' });
  assert.ok(enTheme.some((c) => c.id === 'theme.cycle' && c.title.includes('theme')));
  assert.deepEqual(rendererMod.filterCommands('不存在的命令xyz'), []);

  const storage = createMemoryStorage();
  const calls = [];
  const { doc } = createFakeDom();
  const scheduled = [];
  let timerSeq = 0;
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    env: { AG_METER_TEST_MODE: '1' },
    now: () => Date.parse('2026-12-24T10:00:00.000Z'),
    setTimeout: (fn) => { timerSeq += 1; scheduled.push(fn); return timerSeq; },
    clearTimeout: () => { },
    actionHandlers: {
      toggleMode: (args) => { calls.push({ handler: 'toggleMode', args }); return 'toggled'; },
      exportSession: (args) => { calls.push({ handler: 'exportSession', args }); return 'exported'; },
      openStorageCleanup: (args) => { calls.push({ handler: 'openStorageCleanup', args }); return 'storage'; },
      setTheme: (args) => { calls.push({ handler: 'setTheme', args }); return 'theme'; }
    }
  });
  controller.start();
  assert.ok(doc.getElementById('ag-command-palette-and-nav-styles'), '应注入样式节点');
  assert.ok(doc.getElementById('ag-cmdk-nav-root'), '应挂载根节点');

  // Ctrl+K 打开命令面板
  const openEvt = makeKeyEvent({ key: 'k', code: 'KeyK', ctrlKey: true });
  assert.equal(controller.handleKeyDown(openEvt), true);
  assert.equal(openEvt.defaultPrevented, true);
  let state = controller.getPaletteState();
  assert.equal(state.open, true);
  assert.equal(state.mode, 'command');
  assert.ok(state.commandItems.length >= 17);

  // 输入 > 前缀过滤命令
  controller.setPaletteInput('>mode');
  state = controller.getPaletteState();
  assert.equal(state.mode, 'command');
  assert.deepEqual(state.commandItems.map((c) => c.id), ['mode.toggle']);

  // Enter 执行当前选中命令并关闭面板
  const enterEvt = makeKeyEvent({ key: 'Enter' });
  assert.equal(controller.handleKeyDown(enterEvt), true);
  assert.equal(calls[0].handler, 'toggleMode');
  assert.equal(controller.getPaletteState().open, false);

  // 过滤导出命令并执行参数透传
  controller.openPalette();
  controller.setPaletteInput('>export json');
  assert.deepEqual(controller.getPaletteState().commandItems.map((c) => c.id), ['session.export.json']);
  const execRes = controller.selectPaletteItem(0);
  assert.equal(execRes.ok, true);
  assert.deepEqual(calls[1], { handler: 'exportSession', args: { format: 'json' } });

  // 主题与存储清理命令
  controller.openPalette();
  controller.setPaletteInput('>深色');
  assert.ok(controller.getPaletteState().commandItems.some((c) => c.id === 'theme.dark'));
  controller.setPaletteInput('>storage');
  assert.equal(controller.selectPaletteItem(0).id, 'storage.cleanup');
  assert.equal(calls[2].handler, 'openStorageCleanup');

  // Alt+Shift+S 全局快捷键触发存储清理
  const storageEvt = makeKeyEvent({ key: 'S', code: 'KeyS', altKey: true, shiftKey: true });
  assert.equal(controller.handleKeyDown(storageEvt), true);
  assert.equal(storageEvt.defaultPrevented, true);
  assert.equal(calls.filter((c) => c.handler === 'openStorageCleanup').length, 2);

  // 面板内键盘上下选择与 Escape 关闭
  controller.openPalette();
  controller.setPaletteInput('>theme');
  const beforeIndex = controller.getPaletteState().selectedIndex;
  controller.handleKeyDown(makeKeyEvent({ key: 'ArrowDown' }));
  assert.equal(controller.getPaletteState().selectedIndex, beforeIndex + 1);
  controller.handleKeyDown(makeKeyEvent({ key: 'Escape' }));
  assert.equal(controller.getPaletteState().open, false);

  // 缺少处理器时返回明确错误
  const missing = controller.executeCommand('community.open');
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'HANDLER_UNAVAILABLE');

  // 通过左栏/顶栏搜索触发器点击打开面板
  const trigger = doc.createElement('button');
  trigger.setAttribute('data-ag-cmd-search-trigger', '1');
  doc.body.appendChild(trigger);
  assert.equal(controller.attachSearchTriggers(doc), 1);
  trigger.click();
  assert.equal(controller.getPaletteState().open, true);
  trigger.click();
  assert.equal(controller.getPaletteState().open, false);

  // 普通单键与可编辑区域输入不触发快捷键
  assert.equal(controller.handleKeyDown(makeKeyEvent({ key: 'k' })), false);
  assert.equal(controller.handleKeyDown(makeKeyEvent({ key: 'm', altKey: true, target: { tagName: 'INPUT' } })), true);

  controller.dispose();
  assert.equal(doc.getElementById('ag-cmdk-nav-root'), null);
  assert.equal(doc.getElementById('ag-command-palette-and-nav-styles'), null);
});

test('Ctrl+K 全文检索模式与 #tag / 项目 / 时间范围组合筛选及中文高亮', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-cmdk-search-');
  const now = Date.parse('2026-12-24T10:00:00.000Z');
  const iso = (ms) => new Date(ms).toISOString();
  writeTranscript(rootDir, 'sess-a', [
    userStep(0, '排查中文检索卡顿与内存占用', iso(now - 2 * DAY_MS)),
    assistantStep(1, '已定位到 <script>alert(1)</script> 文本注入测试 与 检索卡顿', iso(now - 2 * DAY_MS + 1000))
  ]);
  writeTranscript(rootDir, 'sess-b', [
    userStep(0, '另一个项目的中文检索记录', iso(now - 20 * DAY_MS))
  ]);
  const index = createSessionSearchIndex({
    appDataDirs: [rootDir],
    stateDir: path.join(rootDir, 'state'),
    metadata: {
      'sess-a': { title: '检索性能排查', projectName: 'AlphaProject' },
      'sess-b': { title: '旧项目记录', projectName: 'BetaProject' }
    }
  });
  await index.indexAll();
  index.addTag('sess-a', 'perf');
  index.addTag('sess-a', '中文');
  index.addTag('sess-b', 'perf');

  const storage = createMemoryStorage();
  const { doc } = createFakeDom();
  const scheduled = [];
  let timerSeq = 0;
  const jumped = [];
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    searchIndex: index,
    env: { AG_METER_TEST_MODE: '1' },
    now: () => now,
    projects: ['AlphaProject', 'BetaProject'],
    onJumpToMessage: (payload) => { jumped.push(payload); },
    setTimeout: (fn) => { timerSeq += 1; scheduled.push(fn); return timerSeq; },
    clearTimeout: () => { }
  });
  controller.start();

  controller.openPalette();
  controller.setPaletteInput('中文检索');
  assert.equal(controller.getPaletteState().mode, 'search');
  assert.equal(scheduled.length >= 1, true, '搜索模式应通过 16ms 节流调度');
  controller.flushPendingSearch();
  let state = controller.getPaletteState();
  assert.equal(state.searchTotal, 2);
  assert.equal(state.searchResults.length, 2);

  // 命中中文高亮片段，并正确转义 HTML
  const markup = controller.getMarkup().list;
  assert.ok(markup.includes('<mark class="ag-cp-hl">中文检索</mark>'));
  assert.ok(!markup.includes('<script>alert(1)</script>'), '高亮渲染必须转义原始 HTML');

  // 搜索包含标签尖括号的内容时，片段必须转义而非注入
  controller.setPaletteInput('script');
  controller.flushPendingSearch();
  const escapedMarkup = controller.getMarkup().list;
  assert.ok(escapedMarkup.includes('&lt;'));
  assert.ok(escapedMarkup.includes('script'));
  assert.ok(!escapedMarkup.includes('<script>alert(1)</script>'));
  assert.ok(!escapedMarkup.includes('<script>'));
  controller.setPaletteInput('中文检索');
  controller.flushPendingSearch();

  // 点击标签胶囊筛选（#perf）
  state.tagPills = controller.getTagPills();
  assert.deepEqual(state.tagPills.map((t) => t.tag).sort(), ['perf', '中文'].sort());
  controller.toggleTagFilter('#perf');
  assert.deepEqual(controller.getPaletteState().filters.tags, ['perf']);
  controller.flushPendingSearch();
  state = controller.getPaletteState();
  assert.equal(state.searchTotal, 2);

  // 叠加项目筛选与近 7 天时间范围 -> 仅 sess-a
  controller.setProjectFilter('AlphaProject');
  controller.setTimeRangeFilter('7d');
  controller.flushPendingSearch();
  state = controller.getPaletteState();
  assert.equal(state.searchTotal, 1);
  assert.equal(state.searchResults[0].cascadeId, 'sess-a');
  assert.equal(state.searchResults[0].projectName, 'AlphaProject');

  // 点击搜索结果跳转到目标消息楼层并关闭面板
  const firstResult = state.searchResults[0];
  const targetHit = firstResult.messageHits[0];
  const jumpRes = controller.selectSearchResult(firstResult);
  assert.equal(jumpRes.ok, true);
  assert.equal(jumped.length, 1);
  assert.equal(jumped[0].cascadeId, 'sess-a');
  assert.equal(jumped[0].stepIndex, targetHit.stepIndex);
  assert.equal(controller.getPaletteState().open, false);

  // 清空时间/项目筛选后使用内联 #标签 语法
  controller.openPalette();
  controller.setPaletteMode('search');
  controller.setFilters({ tags: [], project: '', timeRange: 'all' });
  controller.setPaletteInput('旧项目 #perf');
  controller.flushPendingSearch();
  state = controller.getPaletteState();
  assert.equal(state.searchTotal, 1);
  assert.equal(state.searchResults[0].cascadeId, 'sess-b');

  // 当前会话增删标签
  const tagAdd = controller.addCurrentSessionTag('新标签');
  assert.equal(tagAdd.ok, false);
  assert.equal(tagAdd.error, 'NO_ACTIVE_SESSION');
  controller.dispose();
});

// ===========================================================================
// 5. 消息书签、长会话提问导航与星标按钮
// ===========================================================================

test('消息书签增删、持久化、瞬移与上一条/下一条提问导航', (t) => {
  const storage = createMemoryStorage();
  const { doc } = createFakeDom();
  const jumped = [];
  const messages = [
    { stepIndex: 0, turnIndex: 1, role: 'user', text: '第一条用户提问 内容' },
    { stepIndex: 1, turnIndex: 1, role: 'assistant', text: '第一条助手回复' },
    { stepIndex: 4, turnIndex: 2, role: 'user', text: '第二条用户提问 关键决策' },
    { stepIndex: 5, turnIndex: 2, role: 'assistant', text: '第二条助手回复' },
    { stepIndex: 9, turnIndex: 3, role: 'user', text: '第三条用户提问' }
  ];
  let currentStep = 5;
  let currentStepRaw = 5;
  const makeController = () => rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    env: { AG_METER_TEST_MODE: '1' },
    now: () => 1700000000000,
    getCurrentSession: () => ({ cascadeId: 'sess-bookmark', title: '书签测试会话' }),
    getCurrentStepIndex: () => currentStepRaw,
    getCurrentSessionMessages: () => messages,
    onJumpToMessage: (payload) => { jumped.push(payload); },
    setTimeout: (fn) => fn(),
    clearTimeout: () => { }
  });
  currentStepRaw = currentStep;
  const controller = makeController();
  controller.start();

  // 当前楼层（stepIndex=5）添加书签
  const added = controller.toggleBookmarkAt({});
  assert.equal(added.ok, true);
  assert.equal(added.bookmarked, true);
  assert.equal(added.bookmark.cascadeId, 'sess-bookmark');
  assert.equal(added.bookmark.stepIndex, 5);
  assert.equal(added.bookmark.turnIndex, 2);
  assert.equal(added.bookmark.preview, '第二条助手回复');
  assert.equal(controller.getBookmarks('sess-bookmark').length, 1);
  const storedRaw = JSON.parse(storage.getItem('ag.sessionBookmarks.v1'));
  assert.equal(storedRaw.bookmarks.length, 1);

  // 同一楼层再次切换为移除
  const removed = controller.toggleBookmarkAt({});
  assert.equal(removed.bookmarked, false);
  assert.equal(controller.getBookmarks('sess-bookmark').length, 0);

  // 批量添加两个书签并持久化到新控制器
  const bm1 = controller.toggleBookmarkAt({ stepIndex: 0, role: 'user', preview: '第一问重点' });
  const bm2 = controller.toggleBookmarkAt({ stepIndex: 9 });
  assert.equal(bm1.bookmarked, true);
  assert.equal(bm2.bookmarked, true);
  assert.equal(controller.getBookmarks('sess-bookmark').length, 2);

  const controller2 = makeController();
  controller.dispose();
  controller2.start();
  const persisted = controller2.getBookmarks('sess-bookmark');
  assert.deepEqual(persisted.map((b) => b.stepIndex), [0, 9]);
  assert.equal(persisted[0].preview, '第一问重点');

  // 瞬移到书签楼层
  const jump = controller2.jumpToBookmark(persisted[1].id);
  assert.equal(jump.ok, true);
  assert.equal(jumped[0].cascadeId, 'sess-bookmark');
  assert.equal(jumped[0].stepIndex, 9);
  assert.equal(jumped[0].source, 'bookmark');

  // 打开/关闭书签面板
  controller2.openBookmarksPanel();
  assert.equal(controller2.getPaletteState().bookmarksPanelOpen, true);
  assert.ok(controller2.getMarkup().bookmarks.includes('第一问重点'));
  controller2.closeBookmarksPanel();
  assert.equal(controller2.getPaletteState().bookmarksPanelOpen, false);

  // 移除单个书签
  const removeRes = controller2.removeBookmark(persisted[0].id);
  assert.equal(removeRes.removed, true);
  assert.equal(controller2.getBookmarks('sess-bookmark').length, 1);

  // 上一条 / 下一条用户提问导航
  assert.deepEqual(controller2.getUserTurns(messages).map((m) => m.stepIndex), [0, 4, 9]);
  currentStepRaw = 5;
  jumped.length = 0;
  const prevRes = controller2.jumpToQuestion('prev');
  assert.equal(prevRes.ok, true);
  assert.equal(prevRes.target.stepIndex, 4);
  assert.equal(prevRes.target.turnIndex, 2);

  currentStepRaw = 4;
  const nextRes = controller2.jumpToQuestion('next');
  assert.equal(nextRes.ok, true);
  assert.equal(nextRes.target.stepIndex, 9);

  currentStepRaw = 0;
  const noPrev = controller2.jumpToQuestion('prev');
  assert.equal(noPrev.ok, false);
  assert.equal(noPrev.error, 'NO_TARGET');

  currentStepRaw = 9;
  const noNext = controller2.jumpToQuestion('next');
  assert.equal(noNext.ok, false);

  // Alt+[ / Alt+] 快捷键与命令面板书签瞬移
  currentStepRaw = 5;
  jumped.length = 0;
  const prevKey = makeKeyEvent({ key: '[', code: 'BracketLeft', altKey: true });
  assert.equal(controller2.handleKeyDown(prevKey), true);
  assert.equal(jumped[0].stepIndex, 4);
  const nextKey = makeKeyEvent({ key: ']', code: 'BracketRight', altKey: true });
  assert.equal(controller2.handleKeyDown(nextKey), true);
  assert.equal(jumped[1].stepIndex, 9);

  controller2.openPalette();
  controller2.setPaletteInput('>第三条用户提问');
  const paletteItems = controller2.getPaletteState().paletteItems;
  const bookmarkItem = paletteItems.find((item) => item.kind === 'bookmark');
  assert.ok(bookmarkItem, '命令面板应聚合匹配的书签楼层');
  controller2.selectPaletteItem(paletteItems.indexOf(bookmarkItem));
  assert.equal(jumped[jumped.length - 1].stepIndex, 9);

  // 消息星标挂载：悬停按钮点击可增删书签
  const messageNode = doc.createElement('div');
  messageNode.setAttribute('data-ag-message-role', 'user');
  messageNode.setAttribute('data-ag-step-index', '4');
  messageNode.setAttribute('data-ag-turn-index', '2');
  messageNode.setAttribute('data-ag-cascade-id', 'sess-bookmark');
  const root = doc.getElementById('ag-cmdk-nav-root');
  root.appendChild(messageNode);
  const attached = controller2.enhanceMessageStars(root);
  assert.equal(attached, 1);
  const star = messageNode.querySelector('.ag-msg-star');
  assert.ok(star);
  assert.ok(star.innerHTML.includes('<svg'));
  assert.ok(!/[\u{1F000}-\u{1FAFF}]/u.test(star.innerHTML));
  star.click();
  assert.equal(controller2.getBookmarks('sess-bookmark').some((b) => b.stepIndex === 4), true);
  assert.equal(controller2.enhanceMessageStars(root), 0, '已挂载星标的消息不重复挂载');

  controller.dispose();
  controller2.dispose();
});

// ===========================================================================
// 6. 全局快捷键冲突检测、自定义录制与持久化
// ===========================================================================

test('快捷键规范化、冲突检测、录制改键与恢复默认持久化', (t) => {
  assert.equal(rendererMod.normalizeShortcut('ctrl+k'), 'Ctrl+K');
  assert.equal(rendererMod.normalizeShortcut('Shift+Alt+S'), 'Alt+Shift+S');
  assert.equal(rendererMod.normalizeShortcut('control+alt+p'), 'Ctrl+Alt+P');
  assert.equal(rendererMod.normalizeShortcut('k'), '', '普通单键不构成全局快捷键');
  assert.equal(rendererMod.normalizeShortcut('Shift+K'), '');
  assert.equal(rendererMod.normalizeShortcut('F8'), 'F8');

  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'k', ctrlKey: true })), 'Ctrl+K');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: '[', altKey: true })), 'Alt+[');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: ']', altKey: true })), 'Alt+]');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'b', altKey: true })), 'Alt+B');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'm', altKey: true })), 'Alt+M');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'S', altKey: true, shiftKey: true })), 'Alt+Shift+S');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'a' })), '');
  assert.equal(rendererMod.eventToShortcut(makeKeyEvent({ key: 'Control', ctrlKey: true })), '');

  const conflicts = rendererMod.findShortcutConflicts({
    'palette.open': 'Ctrl+K',
    'nav.prevQuestion': 'ctrl+k',
    'mode.toggle': 'Alt+M'
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].shortcut, 'Ctrl+K');
  assert.deepEqual(conflicts[0].actions.sort(), ['nav.prevQuestion', 'palette.open'].sort());

  const storage = createMemoryStorage();
  const manager = rendererMod.createShortcutManager({ storage });
  assert.equal(manager.get('palette.open'), 'Ctrl+K');
  assert.equal(manager.get('nav.prevQuestion'), 'Alt+[');
  assert.equal(manager.get('nav.nextQuestion'), 'Alt+]');
  assert.equal(manager.get('bookmark.toggle'), 'Alt+B');
  assert.equal(manager.get('mode.toggle'), 'Alt+M');
  assert.equal(manager.get('storage.cleanup'), 'Alt+Shift+S');

  // 冲突改键被拒绝
  const conflictSet = manager.set('nav.prevQuestion', 'Alt+M');
  assert.equal(conflictSet.ok, false);
  assert.equal(conflictSet.error, 'SHORTCUT_CONFLICT');
  assert.equal(conflictSet.conflictWith, 'mode.toggle');
  assert.equal(manager.get('nav.prevQuestion'), 'Alt+[');

  // 非法单键与未知动作被拒绝
  assert.equal(manager.set('nav.prevQuestion', 'k').error, 'INVALID_SHORTCUT');
  assert.equal(manager.set('unknown.action', 'Ctrl+U').error, 'UNKNOWN_ACTION');

  // 合法改键并持久化
  const okSet = manager.set('nav.prevQuestion', 'Ctrl+Alt+P');
  assert.equal(okSet.ok, true);
  assert.equal(okSet.shortcut, 'Ctrl+Alt+P');
  const stored = JSON.parse(storage.getItem('ag.commandPalette.shortcuts.v1'));
  assert.equal(stored.overrides['nav.prevQuestion'], 'Ctrl+Alt+P');
  const managerReloaded = rendererMod.createShortcutManager({ storage });
  assert.equal(managerReloaded.get('nav.prevQuestion'), 'Ctrl+Alt+P');
  assert.equal(managerReloaded.getConflicts().length, 0);

  // 恢复单个动作与全部默认
  const resetOne = manager.set('palette.open', 'Ctrl+Shift+K');
  assert.equal(resetOne.ok, true);
  manager.resetAction('palette.open');
  assert.equal(manager.get('palette.open'), 'Ctrl+K');
  manager.resetAll();
  assert.equal(manager.get('nav.prevQuestion'), 'Alt+[');
  const storedAfterReset = JSON.parse(storage.getItem('ag.commandPalette.shortcuts.v1'));
  assert.deepEqual(storedAfterReset.overrides, {});

  // 控制器录制改键 + 冲突提示 + 重置
  const { doc } = createFakeDom();
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage,
    env: { AG_METER_TEST_MODE: '1' },
    actionHandlers: { toggleMode: () => 'ok', openStorageCleanup: () => 'ok' }
  });
  controller.openShortcutPanel();
  let panelState = controller.getShortcutPanelState();
  assert.equal(panelState.open, true);
  assert.equal(panelState.shortcuts.length, 6);
  assert.ok(panelState.shortcuts.every((s) => s.isDefault));

  controller.beginShortcutRecording('nav.prevQuestion');
  const conflictRecord = controller.recordShortcut(null, makeKeyEvent({ key: 'm', altKey: true }));
  assert.equal(conflictRecord.ok, false);
  assert.equal(conflictRecord.error, 'SHORTCUT_CONFLICT');
  panelState = controller.getShortcutPanelState();
  assert.equal(panelState.recordingAction, 'nav.prevQuestion');
  assert.equal(panelState.lastShortcutError.error, 'SHORTCUT_CONFLICT');

  const goodRecord = controller.recordShortcut(null, makeKeyEvent({ key: 'p', ctrlKey: true, altKey: true }));
  assert.equal(goodRecord.ok, true);
  assert.equal(controller.getShortcuts()['nav.prevQuestion'], 'Ctrl+Alt+P');
  assert.equal(controller.getShortcutPanelState().recordingAction, null);

  // 录制态下 handleKeyDown 拦截按键并完成录制，Escape 取消录制
  controller.beginShortcutRecording('mode.toggle');
  const recordEvt = makeKeyEvent({ key: 'j', ctrlKey: true, altKey: true });
  assert.equal(controller.handleKeyDown(recordEvt), true);
  assert.equal(recordEvt.defaultPrevented, true);
  assert.equal(controller.getShortcuts()['mode.toggle'], 'Ctrl+Alt+J');
  controller.beginShortcutRecording('mode.toggle');
  const cancelEvt = makeKeyEvent({ key: 'Escape' });
  assert.equal(controller.handleKeyDown(cancelEvt), true);
  assert.equal(controller.getShortcutPanelState().recordingAction, null);

  // 自定义后的快捷键实际生效
  const customModeEvt = makeKeyEvent({ key: 'j', ctrlKey: true, altKey: true });
  assert.equal(controller.handleKeyDown(customModeEvt), true, '自定义 Alt+Ctrl+J 应触发模式切换');

  controller.resetShortcuts(null);
  assert.equal(controller.getShortcuts()['mode.toggle'], 'Alt+M');
  controller.dispose();
});

// ===========================================================================
// 7. 代码块增强：另存为、默认编辑器测试态拦截、折叠条共存与扩展名推断
// ===========================================================================

test('代码块扩展名推断与文件名生成', () => {
  assert.equal(rendererMod.inferCodeExtension('javascript'), 'js');
  assert.equal(rendererMod.inferCodeExtension('language-TypeScript'), 'ts');
  assert.equal(rendererMod.inferCodeExtension('python'), 'py');
  assert.equal(rendererMod.inferCodeExtension('rust'), 'rs');
  assert.equal(rendererMod.inferCodeExtension('json'), 'json');
  assert.equal(rendererMod.inferCodeExtension('bash'), 'sh');
  assert.equal(rendererMod.inferCodeExtension('markdown'), 'md');
  assert.equal(rendererMod.inferCodeExtension(''), 'txt');
  assert.equal(rendererMod.inferCodeExtension('weird<lang>'), 'weirdlang');
  assert.equal(rendererMod.buildCodeBlockFileName('rust', { timestamp: 123456 }), 'code-snippet-123456.rs');

  assert.equal(resolveCodeBlockExtension('PowerShell'), 'ps1');
  assert.equal(resolveCodeBlockExtension('unknown$$$'), 'unknown');
});

test('代码块动作栏与折叠条共存、另存为回调与测试态默认编辑器 100% 拦截零外部进程', async (t) => {
  const spawnCalls = [];
  const spawnMock = t.mock.method(cp, 'spawn', (...args) => {
    spawnCalls.push(args);
    throw new Error('测试态禁止真实 child_process.spawn');
  });
  const tmpStateDir = makeTmpDir(t, 'acv-editor-guard-');

  // 后端接口在测试态严格拦截且不写预览文件
  const blockedByTestMode = await openCodeBlockWithDefaultEditor(
    { code: 'print("hi")', language: 'python' },
    { stateDir: tmpStateDir, env: { AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' } }
  );
  assert.deepEqual(blockedByTestMode, { ok: true, blockedInTestMode: true });
  const blockedByNodeTest = await openCodeBlockWithDefaultEditor(
    { code: 'print("hi")', language: 'python' },
    { stateDir: tmpStateDir, env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: 'child-v8' } }
  );
  assert.deepEqual(blockedByNodeTest, { ok: true, blockedInTestMode: true });
  const blockedByProcessEnv = await openCodeBlockWithDefaultEditor(
    { code: 'console.log(1)', language: 'js' },
    { stateDir: tmpStateDir }
  );
  assert.deepEqual(blockedByProcessEnv, { ok: true, blockedInTestMode: true });
  assert.equal(fs.existsSync(path.join(tmpStateDir, 'code-block-previews')), false, '测试态不得写入预览文件');
  assert.equal(spawnCalls.length, 0, '测试态真实 spawn 调用次数必须为 0');
  assert.equal(spawnMock.mock.callCount(), 0);

  // 渲染层接口测试态拦截：注入的 bridge / fetch 均不被调用
  let bridgeCalls = 0;
  let fetchCalls = 0;
  const blockedRenderer = await rendererMod.openCodeBlockInEditor(
    { code: 'const a = 1;', language: 'javascript' },
    {
      env: { AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' },
      openCodeBlock: () => { bridgeCalls += 1; return { ok: true }; },
      fetch: () => { fetchCalls += 1; return Promise.resolve({ ok: true }); },
      backendUrl: 'http://127.0.0.1:1/open-code'
    }
  );
  assert.deepEqual(blockedRenderer, { ok: true, blockedInTestMode: true });
  assert.equal(bridgeCalls, 0);
  assert.equal(fetchCalls, 0);

  // 生产态后端桥接（显式清空测试环境变量 + fake spawn）写入预览文件并调用系统打开器
  const fakeSpawnCalls = [];
  const prodResult = await openCodeBlockWithDefaultEditor(
    { code: 'fn main() { println!("ok"); }', language: 'rust', fileName: 'demo.rs' },
    {
      stateDir: tmpStateDir,
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      platform: 'win32',
      now: () => 1700000000000,
      spawn: (cmd, args, opts) => {
        fakeSpawnCalls.push({ cmd, args, opts });
        return { unref() { } };
      }
    }
  );
  assert.equal(prodResult.ok, true);
  assert.equal(prodResult.blockedInTestMode, false);
  assert.equal(prodResult.filePath, path.join(tmpStateDir, 'code-block-previews', 'demo-1700000000000.rs'));
  assert.equal(fs.readFileSync(prodResult.filePath, 'utf8'), 'fn main() { println!("ok"); }');
  assert.equal(fakeSpawnCalls.length, 1);
  assert.equal(fakeSpawnCalls[0].cmd, 'rundll32.exe');
  assert.equal(fakeSpawnCalls[0].args[0], 'url.dll,FileProtocolHandler');
  assert.equal(fakeSpawnCalls[0].opts.windowsHide, true);
  assert.equal(spawnCalls.length, 0, '注入 fake spawn 时不得调用真实 child_process.spawn');

  // 生产态渲染层桥接放行
  let prodBridgePayload = null;
  const prodRenderer = await rendererMod.openCodeBlockInEditor(
    { code: 'hello', language: 'python' },
    {
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      now: () => 1700000000000,
      openCodeBlock: (payload) => { prodBridgePayload = payload; return { ok: true, status: 'opened' }; }
    }
  );
  assert.equal(prodRenderer.ok, true);
  assert.equal(prodBridgePayload.language, 'python');
  assert.equal(prodBridgePayload.fileName, 'code-snippet-1700000000000.py');

  // 渲染层代码块增强：折叠条共存、按钮动作、测试态拦截与不重复挂载
  const { doc } = createFakeDom();
  const chat = doc.createElement('div');
  doc.body.appendChild(chat);
  const pre = doc.createElement('pre');
  const codeEl = doc.createElement('code');
  codeEl.setAttribute('class', 'language-python');
  codeEl.textContent = 'print("hello")';
  pre.appendChild(codeEl);
  chat.appendChild(pre);
  // 模拟已有折叠条
  const collapseBar = doc.createElement('div');
  collapseBar.setAttribute('data-ag-cc-bar', 'true');
  collapseBar.className = 'ag-cc-bar';
  chat.appendChild(collapseBar);

  // 插件自有面板内的代码块应跳过
  const pluginRoot = doc.createElement('div');
  pluginRoot.id = 'ag-meter-root';
  const pluginPre = doc.createElement('pre');
  pluginRoot.appendChild(pluginPre);
  doc.body.appendChild(pluginRoot);

  const savedPayloads = [];
  let enhancerBridgeCalls = 0;
  const enhancer = rendererMod.createCodeBlockEnhancer({
    document: doc,
    lang: 'zh-CN',
    testMode: () => true,
    now: () => 1700000000000,
    onSaveCodeBlock: (payload) => { savedPayloads.push(payload); return { ok: true, saved: true, fileName: payload.fileName }; },
    openCodeBlock: () => { enhancerBridgeCalls += 1; return { ok: true }; }
  });
  const mounted = enhancer.enhanceAll(chat);
  assert.equal(mounted, 1);
  assert.equal(enhancer.enhanceAll(chat), 0, '重复扫描不应重复挂载');
  assert.equal(enhancer.enhanceAll(pluginRoot), 0, '插件自有面板代码块不挂载动作栏');
  assert.equal(pre.getAttribute('data-ag-cb-enhanced'), 'true');

  const inlineBar = collapseBar.querySelector('[data-ag-cb-bar="true"]');
  assert.ok(inlineBar, '动作栏应挂入已有折叠条实现共存');
  const saveBtn = inlineBar.querySelector('[data-ag-cb-action="save"]');
  const editorBtn = inlineBar.querySelector('[data-ag-cb-action="open-editor"]');
  assert.ok(saveBtn && editorBtn);
  assert.ok(saveBtn.innerHTML.includes('<svg'));
  assert.ok(!/[\u{1F000}-\u{1FAFF}]/u.test(saveBtn.innerHTML + editorBtn.innerHTML));

  saveBtn.click();
  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].code, 'print("hello")');
  assert.equal(savedPayloads[0].language, 'python');
  assert.equal(savedPayloads[0].ext, 'py');
  assert.equal(savedPayloads[0].fileName, 'code-snippet-1700000000000.py');

  const blockedClick = await enhancer.openCodeBlockWithEditor({ pre });
  assert.deepEqual(blockedClick, { ok: true, blockedInTestMode: true });
  assert.equal(enhancerBridgeCalls, 0);

  // 控制器默认测试环境下同样拦截
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage: createMemoryStorage(),
    actionHandlers: {},
    onSaveCodeBlock: (payload) => ({ ok: true, saved: payload.fileName })
  });
  const ctrlBlocked = await controller.openCodeBlockWithEditor({ pre });
  assert.deepEqual(ctrlBlocked, { ok: true, blockedInTestMode: true });
  const ctrlSave = await controller.saveCodeBlock({ pre });
  assert.equal(ctrlSave.ok, true);

  enhancer.dispose();
  assert.equal(pre.getAttribute('data-ag-cb-enhanced'), null);
  controller.dispose();
  assert.equal(spawnCalls.length, 0, '全流程测试态真实 child_process.spawn 调用次数必须为 0');
});

test('测试态外部打开判定与路径解析纯函数', () => {
  assert.equal(isTestModeForExternalOpen({ AG_METER_TEST_MODE: '1' }), true);
  assert.equal(isTestModeForExternalOpen({ AG_METER_TEST_MODE: ' 1 ' }), true);
  assert.equal(isTestModeForExternalOpen({ NODE_TEST_CONTEXT: 'child-v8' }), true);
  assert.equal(isTestModeForExternalOpen({ AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: '' }), false);
  assert.equal(isTestModeForExternalOpen({}), false);
  assert.equal(rendererMod.isTestEnvironment({ AG_METER_TEST_MODE: '1' }), true);
  assert.equal(rendererMod.isTestEnvironment({ NODE_TEST_CONTEXT: 'child-v8' }), true);
  assert.equal(rendererMod.isTestEnvironment({}), false);

  const stateDir = resolveDefaultStateDir({ stateDir: path.join(ROOT_DIR, 'tmp-probe') });
  assert.equal(path.isAbsolute(stateDir), true);
  const jobs = discoverTranscriptJobs({ appDataDir: path.join(ROOT_DIR, 'no-such-appdata') });
  assert.equal(jobs.size, 0);
});

// ===========================================================================
// 8. 样式、图标与动画约束
// ===========================================================================

test('命令面板样式使用毛玻璃自适应、动画仅 transform/opacity、含无障碍降级与零彩色 Emoji', () => {
  const css = rendererMod.buildCommandPaletteAndNavCss();
  assert.ok(css.includes('backdrop-filter'));
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(css.includes('@media (prefers-color-scheme: light)'));
  assert.ok(css.includes('.ag-cp-overlay'));
  assert.ok(css.includes('.ag-nav-capsule'));
  assert.ok(css.includes('.ag-cb-bar'));

  // @keyframes 仅允许 opacity 与 transform
  const keyframeBlocks = [...css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\n\}/g)];
  assert.ok(keyframeBlocks.length >= 2);
  for (const block of keyframeBlocks) {
    const declarations = [...block[1].matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)];
    assert.ok(declarations.length > 0);
    for (const decl of declarations) {
      assert.ok(['opacity', 'transform'].includes(decl[1].trim()), `关键帧只允许 opacity/transform，发现 ${decl[1]}`);
    }
  }

  // 不出现 font-weight >= 600 或 bold
  for (const line of css.split(/\r?\n/)) {
    assert.doesNotMatch(line, /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i);
  }

  // 源码与图标零彩色 Windows Emoji
  const source = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const forbidden = /[\u{1F000}-\u{1FAFF}\uFE0F🔄💬📈📊💾🧾⚡📋🌐🖥🔍🎨👤🧠✨📦🖊🟢⚪⏳🚀✅💰🌏❌🎉🩹🛡💡🧊📄📂🔒🔓🧲💎🌗🌓📡🔥⚠⚙✎☀🌙⭐✔✖]/gu;
  const matches = source.match(forbidden);
  assert.equal(matches, null, `前端源码不得出现彩色 Emoji 或符号: ${matches ? matches.join(' ') : ''}`);

  for (const [name, svg] of Object.entries(rendererMod.ICONS)) {
    assert.ok(svg.includes('<svg'), `图标 ${name} 必须为 SVG`);
    assert.ok(svg.includes('viewBox="0 0 16 16"'), `图标 ${name} 必须使用 16 方框`);
    assert.ok(!forbidden.test(svg), `图标 ${name} 不得包含彩色 Emoji`);
    forbidden.lastIndex = 0;
  }
});

// ===========================================================================
// 9. Ultra 主线双向对齐：后端路由兼容分发与前端选项字段兼容
// ===========================================================================

test('Ultra 路由兼容：searchSessions / dispatchSessionSearch / dispatchSessionTagsAction / handleSessionTagsAction 导出与 live-host 路由调用名契合', async (t) => {
  const rootDir = makeTmpDir(t, 'acv-ultra-route-alias-');
  const fixedNow = Date.parse('2026-12-24T10:00:00.000Z');
  const iso = (ms) => new Date(ms).toISOString();
  writeTranscript(rootDir, 'sess-route-1', [
    userStep(0, 'route alias probe keyword combination', iso(fixedNow - 60 * 1000)),
    assistantStep(1, '路由兼容验证 与 route alias probe 结果', iso(fixedNow - 30 * 1000), { model: 'route-test-model' })
  ]);

  // live-host 注册的路由查找名必须全部命中
  assert.equal(typeof searchLib.searchSessions, 'function');
  assert.equal(typeof searchLib.dispatchSessionSearch, 'function');
  assert.equal(typeof searchLib.handleSessionSearchQuery, 'function');
  assert.equal(typeof searchLib.dispatchSessionTagsAction, 'function');
  assert.equal(typeof searchLib.handleSessionTagsAction, 'function');
  assert.equal(typeof searchLib.createSessionSearchDispatcher, 'function');
  assert.equal(typeof searchLib.normalizeTagActionName, 'function');

  const index = createSessionSearchIndex({
    appDataDirs: [rootDir],
    stateDir: path.join(rootDir, 'state'),
    now: () => fixedNow,
    metadata: {
      'sess-route-1': { title: '路由别名验证会话', projectName: 'AliasProject' }
    }
  });
  const dispatcher = searchLib.createSessionSearchDispatcher({ index, now: () => fixedNow });

  // 分发器自动触发索引并返回带统计的检索结果
  const viaDispatcher = await dispatcher.searchSessions({ keyword: 'route alias probe' });
  assert.equal(viaDispatcher.ok, true);
  assert.equal(viaDispatcher.total, 1);
  assert.equal(viaDispatcher.results[0].cascadeId, 'sess-route-1');
  assert.ok(viaDispatcher.stats && viaDispatcher.stats.sessionCount >= 1);
  assert.equal(dispatcher.dispatchSessionSearch, dispatcher.searchSessions);
  assert.equal(dispatcher.handleSessionTagsAction, dispatcher.dispatchSessionTagsAction);

  // 顶层导出走 options 注入索引同样可用（与 live-host 直接调用 searchFn(request) 等价）
  const viaTopLevel = await searchLib.searchSessions({ keyword: '路由兼容验证' }, { index, now: () => fixedNow });
  assert.equal(viaTopLevel.ok, true);
  assert.equal(viaTopLevel.total, 1);
  const viaTopLevelAlias = await searchLib.dispatchSessionSearch({ keyword: '不存在的关键词zzz' }, { index, now: () => fixedNow });
  assert.equal(viaTopLevelAlias.total, 0);

  // 标签动作分发：增删改查与词频云
  const tagAdded = dispatcher.dispatchSessionTagsAction({ action: 'add', cascadeId: 'sess-route-1', tag: '#路由 标签' });
  assert.equal(tagAdded.ok, true);
  assert.equal(tagAdded.changed, true);
  assert.deepEqual(tagAdded.tags, ['路由-标签']);
  const tagListed = dispatcher.handleSessionTagsAction({ action: 'list', cascadeId: 'sess-route-1' });
  assert.equal(tagListed.ok, true);
  assert.deepEqual(tagListed.tags, ['路由-标签']);
  assert.equal(tagListed.tagCloud.distinctTags, 1);
  const cloud = dispatcher.tagsAction({ action: 'cloud' });
  assert.equal(cloud.ok, true);
  assert.equal(cloud.cloud[0].tag, '路由-标签');
  const renamed = dispatcher.tagsAction({ action: 'rename', oldTag: '路由-标签', newTag: '已重命名' });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.affected, 1);
  const tagSet = dispatcher.tagsAction({ action: 'set', cascadeId: 'sess-route-1', tags: ['alpha', 'beta'] });
  assert.deepEqual(tagSet.tags, ['alpha', 'beta']);
  const tagRemoved = dispatcher.tagsAction({ action: 'remove', cascadeId: 'sess-route-1', tag: 'alpha' });
  assert.equal(tagRemoved.removed, true);
  assert.deepEqual(tagRemoved.tags, ['beta']);
  const invalid = dispatcher.tagsAction({ action: 'add', cascadeId: '', tag: 'x' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, 'INVALID_CASCADE_ID');
  const cleared = dispatcher.tagsAction({ action: 'clear', cascadeId: 'sess-route-1' });
  assert.equal(cleared.ok, true);
  const afterClear = dispatcher.tagsAction({ action: 'list', cascadeId: 'sess-route-1' });
  assert.deepEqual(afterClear.tags, []);

  // 顶层标签导出未传 options 时也可用持久化存储正常执行
  const stateDir = makeTmpDir(t, 'acv-ultra-tag-toplevel-');
  const topAdd = searchLib.dispatchSessionTagsAction(
    { action: 'add', cascadeId: 'sess-top-1', tag: 'TopTag' },
    { stateDir, autoIndex: false }
  );
  assert.equal(topAdd.ok, true);
  assert.deepEqual(topAdd.tags, ['toptag']);
  const topList = searchLib.handleSessionTagsAction(
    { action: 'list', cascadeId: 'sess-top-1' },
    { stateDir, autoIndex: false }
  );
  assert.deepEqual(topList.tags, ['toptag']);
  assert.ok(fs.existsSync(path.join(stateDir, searchLib.TAGS_FILE_NAME)));
});

test('Ultra 选项双向兼容：getLang / getTheme / getCurrentSessionId / displayMode / action 回调 / searchBackend / tagsBackend / openSnippetInEditor 与 mount 别名', async (t) => {
  const { doc } = createFakeDom();
  const storage = createMemoryStorage();
  const handlerCalls = [];
  const searchSpecs = [];
  const tagRequests = [];
  const snippetRequests = [];
  const copied = [];
  let currentLang = 'en';
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    storage,
    env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
    now: () => 1700000000000,
    setTimeout: (fn) => { const id = 1; void fn; return id; },
    clearTimeout: () => { },
    getTheme: () => 'light',
    getLang: () => currentLang,
    getCurrentSessionId: () => 'sess-ultra-99',
    getDisplayMode: () => 'compact',
    onToggleDisplayMode: () => { handlerCalls.push('toggleMode'); return 'ok'; },
    onOpenStorageCleanup: () => { handlerCalls.push('storage'); return 'ok'; },
    onToggleBatchMode: () => { handlerCalls.push('batch'); return 'ok'; },
    onExportCurrentSession: () => { handlerCalls.push('export'); return 'ok'; },
    onOpenCommunityLounge: () => { handlerCalls.push('community'); return 'ok'; },
    onOpenContextInsights: () => { handlerCalls.push('context'); return 'ok'; },
    searchBackend: async (spec) => {
      searchSpecs.push(spec);
      return { ok: true, total: 1, results: [{ cascadeId: 'sess-backend-1', title: 'Backend hit', tags: ['热点'], messageHits: [] }] };
    },
    tagsBackend: async (payload) => {
      tagRequests.push(payload);
      if (payload.action === 'cloud') return { ok: true, cloud: [{ tag: '热点', count: 3 }] };
      if (payload.action === 'add') return { ok: true, changed: true, tags: ['热点'] };
      return { ok: true };
    },
    openSnippetInEditor: async (payload) => {
      snippetRequests.push(payload);
      return { ok: true, status: 'opened' };
    },
    writeClipboard: (text) => { copied.push(text); return true; }
  });

  // Ultra 通过 mount() 启动控制器
  assert.equal(typeof controller.mount, 'function');
  controller.mount();
  const root = doc.getElementById('ag-cmdk-nav-root');
  assert.ok(root, 'mount 别名应挂载根节点');
  assert.equal(root.className.includes('light-theme'), true, 'getTheme=light 应切换浅色类');
  assert.equal(root.getAttribute('data-ag-cp-theme'), 'light');
  assert.equal(controller.getCopy().paletteTitle, 'Global commands & search', 'getLang 返回值应即时决定界面语言');

  // 动作回调映射：命令执行透传至 Ultra 传入的顶层回调
  controller.executeCommand('mode.toggle');
  controller.executeCommand('storage.cleanup');
  controller.executeCommand('session.batchManage');
  controller.executeCommand('session.export.md');
  controller.executeCommand('community.open');
  controller.executeCommand('context.summary');
  assert.deepEqual(handlerCalls, ['toggleMode', 'storage', 'batch', 'export', 'community', 'context']);
  assert.equal(controller.getPaletteState().displayMode, 'compact');

  // getCurrentSessionId 支持：书签与标签动作均解析为当前会话
  const bm = controller.toggleBookmarkAt({ stepIndex: 2, preview: '后端兼容书签' });
  assert.equal(bm.ok, true);
  assert.equal(bm.bookmark.cascadeId, 'sess-ultra-99');

  // searchBackend 异步检索
  controller.openPalette({ mode: 'search' });
  controller.setPaletteInput('needle-backend');
  controller.flushPendingSearch();
  const results = await controller.waitForSearch();
  assert.equal(searchSpecs.length, 1);
  assert.equal(searchSpecs[0].keyword, 'needle-backend');
  assert.equal(results.length, 1);
  assert.equal(results[0].cascadeId, 'sess-backend-1');
  assert.equal(controller.getPaletteState().searchTotal, 1);

  // tagsBackend 标签云与标签写入
  const cloud = await controller.refreshTagCloud();
  assert.equal(cloud.some((item) => item.tag === '热点' && item.count === 3), true);
  assert.equal(controller.getTagPills().some((item) => item.tag === '热点'), true);
  const added = await controller.addCurrentSessionTag('新标签');
  assert.equal(added.ok, true);
  const addReq = tagRequests.find((req) => req.action === 'add');
  assert.equal(addReq.cascadeId, 'sess-ultra-99');
  assert.equal(addReq.tag, '新标签');
  const removed = await controller.removeCurrentSessionTag('新标签');
  assert.equal(removed.ok, true);
  assert.equal(tagRequests.some((req) => req.action === 'remove' && req.cascadeId === 'sess-ultra-99'), true);

  // openSnippetInEditor 桥接：把代码块 { code, language } 转换为路由载荷 { content, ext }
  currentLang = 'zh-CN';
  const editorResult = await controller.openCodeBlockWithEditor({ code: 'const answer = 42;', language: 'javascript' });
  assert.equal(editorResult.ok, true);
  assert.equal(snippetRequests.length, 1);
  assert.equal(snippetRequests[0].content, 'const answer = 42;');
  assert.equal(snippetRequests[0].ext, 'js');
  assert.equal(snippetRequests[0].language, 'javascript');
  assert.equal(snippetRequests[0].code, 'const answer = 42;');

  controller.dispose();
  assert.equal(doc.getElementById('ag-cmdk-nav-root'), null);
});

// ===========================================================================
// 10. 自主新增：当前会话代码块与 Markdown 表格汇总提取抽屉
// ===========================================================================

test('前端纯函数：代码块与 Markdown 表格解析、TSV 转义与空输入降级', () => {
  const sampleText = [
    '说明段落',
    '```javascript',
    'const a = 1;',
    'const b = 2;',
    '```',
    '',
    '| 名称 | 数量 | 备注 |',
    '| :--- | ---: | :---: |',
    '| 苹果 | 3 | 含 \\| 竖线 |',
    '| 香蕉 | "5" | 普通 |',
    '',
    '```markdown',
    '| 代码内 | 不应 | 解析 |',
    '| --- | --- | --- |',
    '| fake | table | here |',
    '```',
    '~~~python',
    'print("hi")',
    '~~~'
  ].join('\n');

  const codeBlocks = rendererMod.extractCodeBlocksFromText(sampleText);
  assert.equal(codeBlocks.length, 3);
  assert.equal(codeBlocks[0].language, 'javascript');
  assert.equal(codeBlocks[0].code, 'const a = 1;\nconst b = 2;');
  assert.equal(codeBlocks[0].lineCount, 2);
  assert.equal(codeBlocks[1].language, 'markdown');
  assert.equal(codeBlocks[1].code.includes('| fake | table | here |'), true);
  assert.equal(codeBlocks[2].language, 'python');
  assert.equal(codeBlocks[2].code, 'print("hi")');
  assert.equal(codeBlocks[2].lineCount, 1);
  // 未闭合围栏不产生半截代码块
  assert.deepEqual(rendererMod.extractCodeBlocksFromText('```js\nconst open = 1;'), []);
  assert.deepEqual(rendererMod.extractCodeBlocksFromText(''), []);
  assert.deepEqual(rendererMod.extractCodeBlocksFromText(null), []);

  const tables = rendererMod.extractTablesFromText(sampleText);
  assert.equal(tables.length, 1, '围栏代码块内的伪表格不得被解析');
  const table = tables[0];
  assert.deepEqual(table.headers, ['名称', '数量', '备注']);
  assert.deepEqual(table.alignments, ['left', 'right', 'center']);
  assert.equal(table.rowCount, 2);
  assert.equal(table.columnCount, 3);
  assert.deepEqual(table.rows[0], ['苹果', '3', '含 | 竖线']);
  assert.deepEqual(table.rows[1], ['香蕉', '"5"', '普通']);
  assert.equal(table.markdown.split('\n').length, 4);
  assert.equal(table.tsv, '名称\t数量\t备注\n苹果\t3\t含 | 竖线\n香蕉\t"""5"""\t普通');
  assert.deepEqual(rendererMod.extractTablesFromText(''), []);
  assert.deepEqual(rendererMod.extractTablesFromText('没有表格'), []);

  // TSV 转义：制表符、换行、回车与双引号按引号字段规则包裹并双写双引号
  assert.equal(rendererMod.escapeTsvCell('plain'), 'plain');
  assert.equal(rendererMod.escapeTsvCell('a\tb'), '"a\tb"');
  assert.equal(rendererMod.escapeTsvCell('he said "hi"'), '"he said ""hi"""');
  assert.equal(rendererMod.escapeTsvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(rendererMod.escapeTsvCell('cr\rhere'), '"cr\rhere"');
  assert.equal(rendererMod.escapeTsvCell(null), '');
  const tricky = rendererMod.tableToTsv({
    headers: ['col\t1', 'col"2'],
    rows: [['x\ty', 'he said "hi"'], ['line1\nline2', 'plain']]
  });
  assert.equal(
    tricky,
    '"col\t1"\t"col""2"\n"x\ty"\t"he said ""hi"""\n"line1\nline2"\tplain'
  );

  // 整会话提取：聚合多条消息中的代码块与表格并附带定位元数据
  const extracted = rendererMod.extractSessionArtifacts([
    { role: 'user', stepIndex: 0, text: '帮我看这段代码\n```ts\nconst n: number = 1;\n```' },
    { role: 'assistant', stepIndex: 1, turnIndex: 1, content: [{ type: 'text', text: sampleText }] },
    null,
    { role: 'assistant', stepIndex: 2 }
  ]);
  assert.equal(extracted.totalCodeBlocks, 4);
  assert.equal(extracted.totalTables, 1);
  assert.equal(extracted.total, 5);
  assert.equal(extracted.codeBlocks[0].language, 'ts');
  assert.equal(extracted.codeBlocks[0].ext, 'ts');
  assert.equal(extracted.codeBlocks[0].stepIndex, 0);
  assert.equal(extracted.codeBlocks[1].turnIndex, 1);
  assert.equal(extracted.codeBlocks[1].language, 'javascript');
  assert.equal(extracted.tables[0].stepIndex, 1);
  assert.equal(extracted.tables[0].id, 'table:0');
  const empty = rendererMod.extractSessionArtifacts([]);
  assert.deepEqual(empty, { codeBlocks: [], tables: [], totalCodeBlocks: 0, totalTables: 0, total: 0 });
  assert.deepEqual(rendererMod.extractSessionArtifacts(null), empty);
});

test('当前会话代码块与表格提取抽屉：Ctrl+K 命令打开、一键复制/TSV/Markdown、另存为、编辑器与空会话安全降级', async (t) => {
  const { doc } = createFakeDom();
  const copied = [];
  const savedPayloads = [];
  const editorRequests = [];
  const messages = [
    {
      role: 'user',
      stepIndex: 0,
      turnIndex: 0,
      text: '对比方案表格如下：\n\n| 指标 | 方案A | 方案B |\n| --- | ---: | :---: |\n| 延迟 | 12ms | 8ms |\n| 备注 | "稳定" | 含 \\| 管道 |\n'
    },
    {
      role: 'assistant',
      stepIndex: 1,
      turnIndex: 1,
      text: '示例实现：\n```javascript\nconst x = 1;\nconsole.log(x);\n```\n以及脚本：\n```python\nprint("ok")\n```'
    }
  ];
  const controller = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage: createMemoryStorage(),
    env: { AG_METER_TEST_MODE: '1' },
    now: () => 1700000000000,
    getCurrentSessionMessages: () => messages,
    onSaveCodeBlock: (payload) => { savedPayloads.push(payload); return { ok: true, saved: true, fileName: payload.fileName }; },
    writeClipboard: (text) => { copied.push(text); return true; }
  });
  controller.start();

  // 命令面板中可直接检索并执行提取命令
  assert.ok(rendererMod.filterCommands('代码块', { lang: 'zh-CN' }).some((c) => c.id === 'session.extractArtifacts'));
  assert.ok(rendererMod.filterCommands('tsv', { lang: 'en' }).some((c) => c.id === 'session.extractArtifacts'));
  controller.openPalette();
  controller.setPaletteInput('>提取');
  const items = controller.getPaletteState().commandItems;
  assert.deepEqual(items.map((c) => c.id), ['session.extractArtifacts']);
  const execRes = controller.selectPaletteItem(0);
  assert.equal(execRes.ok, true);
  assert.equal(execRes.result.ok, true);
  assert.equal(execRes.result.codeBlocks, 2);
  assert.equal(execRes.result.tables, 1);
  assert.equal(controller.getPaletteState().artifactsPanelOpen, true);
  assert.equal(controller.getPaletteState().open, false);

  // 抽屉标记渲染：代码块语言标签、行数、表格维度与全部操作按钮
  const root = doc.getElementById('ag-cmdk-nav-root');
  assert.ok(root.querySelector('[data-ag-artifacts-panel="1"]'), '应挂载提取抽屉容器');
  const markup = controller.getMarkup().artifacts;
  assert.ok(markup.includes('ag-art-section-title'));
  assert.ok(markup.includes('javascript · 2'));
  assert.ok(markup.includes('python · 1'));
  assert.ok(markup.includes('2 × 3'));
  assert.ok(markup.includes('data-ag-artifact-copy="code:0"'));
  assert.ok(markup.includes('data-ag-artifact-save="code:0"'));
  assert.ok(markup.includes('data-ag-artifact-editor="code:0"'));
  assert.ok(markup.includes('data-ag-artifact-copy="table:0:tsv"'));
  assert.ok(markup.includes('data-ag-artifact-copy="table:0:md"'));
  assert.ok(markup.includes('data-ag-panel-close="artifacts"'));
  assert.ok(!/[<]script/i.test(markup));
  assert.ok(markup.includes('指标 | 方案A | 方案B'));

  // 代码块一键复制
  const codeCopy = await controller.copyArtifact('code', 0);
  assert.equal(codeCopy.ok, true);
  assert.equal(codeCopy.format, 'code');
  assert.equal(copied[copied.length - 1], 'const x = 1;\nconsole.log(x);');

  // 表格复制为 TSV（可直接粘贴进 Excel / Google Sheets）
  const tsvCopy = await controller.copyArtifact('table', 0, 'tsv');
  assert.equal(tsvCopy.ok, true);
  assert.equal(tsvCopy.format, 'tsv');
  assert.equal(copied[copied.length - 1], '指标\t方案A\t方案B\n延迟\t12ms\t8ms\n备注\t"""稳定"""\t含 | 管道');

  // 表格复制为纯 Markdown
  const mdCopy = await controller.copyArtifact('table', 0, 'md');
  assert.equal(mdCopy.ok, true);
  assert.equal(mdCopy.format, 'markdown');
  assert.equal(
    copied[copied.length - 1],
    '| 指标 | 方案A | 方案B |\n| --- | ---: | :---: |\n| 延迟 | 12ms | 8ms |\n| 备注 | "稳定" | 含 \\| 管道 |'
  );

  // 通过抽屉 DOM 按钮点击触发复制与另存为
  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('data-ag-artifact-copy', 'code:1');
  root.appendChild(copyBtn);
  copyBtn.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copied.includes('print("ok")'), true);
  const saveBtn = doc.createElement('button');
  saveBtn.setAttribute('data-ag-artifact-save', 'code:0');
  root.appendChild(saveBtn);
  saveBtn.click();
  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].code, 'const x = 1;\nconsole.log(x);');
  assert.equal(savedPayloads[0].language, 'javascript');
  assert.equal(savedPayloads[0].ext, 'js');
  const editorBtn = doc.createElement('button');
  editorBtn.setAttribute('data-ag-artifact-editor', 'code:0');
  root.appendChild(editorBtn);
  editorBtn.click();
  // 测试态下编辑器桥接被拦截且不触发真实外部进程
  assert.equal(editorRequests.length, 0);

  // 越界索引明确报错
  const missingArtifact = await controller.copyArtifact('table', 9, 'tsv');
  assert.equal(missingArtifact.ok, false);
  assert.equal(missingArtifact.error, 'ARTIFACT_NOT_FOUND');
  const invalidKind = await controller.copyArtifact('video', 0);
  assert.equal(invalidKind.error, 'ARTIFACT_NOT_FOUND');

  // 抽屉关闭（按钮与 Escape）
  const closeBtn = doc.createElement('button');
  closeBtn.setAttribute('data-ag-panel-close', 'artifacts');
  root.appendChild(closeBtn);
  closeBtn.click();
  assert.equal(controller.getArtifactsState().open, false);
  controller.openArtifactsPanel();
  assert.equal(controller.handleKeyDown(makeKeyEvent({ key: 'Escape' })), true);
  assert.equal(controller.getArtifactsState().open, false);
  controller.dispose();

  // 空会话安全降级：零崩溃、空态文案与明确报错
  const emptyDom = createFakeDom();
  const emptyController = rendererMod.createCommandPaletteAndNavController({
    document: emptyDom.doc,
    lang: 'zh-CN',
    storage: createMemoryStorage(),
    env: { AG_METER_TEST_MODE: '1' },
    getCurrentSessionMessages: () => []
  });
  emptyController.start();
  const emptyOpen = emptyController.openArtifactsPanel();
  assert.deepEqual({ ok: emptyOpen.ok, open: emptyOpen.open, codeBlocks: emptyOpen.codeBlocks, tables: emptyOpen.tables, total: emptyOpen.total }, {
    ok: true,
    open: true,
    codeBlocks: 0,
    tables: 0,
    total: 0
  });
  const emptyState = emptyController.getArtifactsState();
  assert.deepEqual(emptyState.codeBlocks, []);
  assert.deepEqual(emptyState.tables, []);
  const emptyMarkup = emptyController.getMarkup().artifacts;
  assert.ok(emptyMarkup.includes('当前会话暂无可提取的代码块或表格'));
  const emptyCopy = await emptyController.copyArtifact('code', 0);
  assert.equal(emptyCopy.ok, false);
  assert.equal(emptyCopy.error, 'ARTIFACT_NOT_FOUND');
  // 配置了 openSnippetInEditor 时仍正常响应另存为与打开编辑器调用
  const bridgeCalls = [];
  const bridgedController = rendererMod.createCommandPaletteAndNavController({
    document: createFakeDom().doc,
    lang: 'zh-CN',
    storage: createMemoryStorage(),
    env: { AG_METER_TEST_MODE: '1' },
    getCurrentSessionMessages: () => messages,
    openSnippetInEditor: (payload) => { bridgeCalls.push(payload); return { ok: true, status: 'opened' }; }
  });
  bridgedController.start();
  const bridgeBlocked = await bridgedController.openCodeBlockWithEditor({ code: 'const y = 2;', language: 'javascript' });
  assert.equal(bridgeBlocked.blockedInTestMode, true);
  assert.equal(bridgeCalls.length, 0, '测试态下不得调用外部编辑器桥接');
  bridgedController.dispose();
  emptyController.dispose();
  void t;
});

// ===========================================================================
// 11. 导航胶囊关闭按钮、持久化隐藏、Ctrl+K 恢复、外部开关与后台静默
// ===========================================================================

test('导航胶囊关闭按钮：样式 DOM 渲染、点击关闭持久化、防重复写盘、不反弹、Ctrl+K 恢复与快捷键保活', () => {
  const css = rendererMod.buildCommandPaletteAndNavCss();
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\s*\{[\s\S]*?display:\s*flex;/, '导航胶囊应恢复 display: flex');
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-capsule\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-divider\s*\{[\s\S]*?height:\s*1px;/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-btn-close\s*\{[\s\S]*?color:\s*var\(--ag-cp-muted\);/);
  assert.match(css, /#ag-cmdk-nav-root \.ag-nav-btn-close:focus-visible\s*\{[\s\S]*?outline:\s*1px solid var\(--ag-cp-accent\);/);

  const baseStorage = createMemoryStorage();
  const setItemCalls = [];
  const trackedStorage = {
    getItem: (k) => baseStorage.getItem(k),
    setItem: (k, v) => {
      setItemCalls.push({ key: k, value: v });
      baseStorage.setItem(k, v);
    },
    removeItem: (k) => baseStorage.removeItem(k)
  };

  const { doc } = createFakeDom();
  const winListeners = new Map();
  doc.defaultView = {
    innerWidth: 1400,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
  };
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.getBoundingClientRect = () => ({ left: 260, top: 40, right: 1100, bottom: 900, width: 840, height: 860 });
  doc.body.appendChild(convView);

  const notifications = [];
  const visibilityChanges = [];
  const jumped = [];
  let currentStep = 4;
  const messages = [
    { stepIndex: 0, turnIndex: 1, role: 'user', text: '第一问' },
    { stepIndex: 4, turnIndex: 2, role: 'user', text: '第二问' },
    { stepIndex: 8, turnIndex: 3, role: 'user', text: '第三问' }
  ];

  const createCtrl = (extraOpts = {}) => rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage: trackedStorage,
    env: { AG_METER_TEST_MODE: '1' },
    observeChatDom: false,
    getCurrentSession: () => ({ cascadeId: 'sess-nav-close', title: '导航测试' }),
    getCurrentStepIndex: () => currentStep,
    getCurrentSessionMessages: () => messages,
    onJumpToMessage: (payload) => { jumped.push(payload); },
    onNotify: (msg, opts) => { notifications.push({ msg, opts }); },
    onNavCapsuleVisibilityChange: (payload) => { visibilityChanges.push(payload); },
    ...extraOpts
  });

  const ctrl = createCtrl();
  ctrl.start();

  const capsule = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.ok(capsule, '应渲染右侧导航胶囊');
  assert.equal(capsule.hidden, false, '默认状态应显示导航胶囊');
  assert.equal(capsule.style.right, '312px', '初始应按对话视口右边界定位');
  assert.equal(ctrl.isNavCapsuleHidden(), false);
  assert.equal(ctrl.isNavCapsuleVisible(), true);

  const divider = capsule.querySelector('.ag-nav-divider');
  assert.ok(divider, '应渲染原风格分隔线');
  assert.equal(divider.getAttribute('aria-hidden'), 'true');

  const closeBtn = capsule.querySelector('[data-ag-nav-action="close"]');
  assert.ok(closeBtn, '应渲染关闭按钮');
  assert.equal(closeBtn.getAttribute('data-ag-nav-close'), '1');
  assert.equal(closeBtn.getAttribute('type'), 'button');
  assert.equal(closeBtn.className, 'ag-nav-btn ag-nav-btn-close');
  assert.equal(closeBtn.getAttribute('title'), '隐藏右侧导航浮条（可按 Ctrl+K 恢复）');
  assert.equal(closeBtn.getAttribute('aria-label'), '隐藏右侧导航浮条（可按 Ctrl+K 恢复）');
  assert.ok(closeBtn.innerHTML.includes(rendererMod.ICONS.close), '关闭按钮应复用 16x16 SVG close 图标');
  assert.ok(closeBtn.innerHTML.includes('<span>关闭</span>'));

  // 初始未变更状态再设为显示时跳过 storage.setItem
  const noopBefore = setItemCalls.length;
  ctrl.setNavCapsuleHidden(false, { persist: true });
  assert.equal(setItemCalls.length, noopBefore, '状态未变更应跳过重复写入 storage');

  // 点击关闭按钮：立即隐藏 + 持久化 + 通知 + 可见性回调
  closeBtn.click();
  assert.equal(capsule.hidden, true);
  assert.equal(capsule.getAttribute('data-ag-nav-hidden-reason'), 'user-closed');
  assert.equal(ctrl.isNavCapsuleHidden(), true);
  assert.equal(ctrl.isNavCapsuleVisible(), false);
  assert.equal(trackedStorage.getItem(rendererMod.NAV_CAPSULE_HIDDEN_STORAGE_KEY), '1');
  assert.equal(setItemCalls.filter((c) => c.key === rendererMod.NAV_CAPSULE_HIDDEN_STORAGE_KEY).length, 1);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].msg, '已隐藏右侧提问导航浮条，按 Ctrl+K 搜索“导航”可随时恢复');
  assert.deepEqual(notifications[0].opts, { tone: 'info', reason: 'nav-capsule-hidden' });
  assert.deepEqual(visibilityChanges[0], {
    visible: false,
    hidden: true,
    userHidden: true,
    reason: 'user-closed'
  });

  // 重复关闭：不重复写盘、不重复弹 toast、不重复触发可见性变更
  const writesAfterClose = setItemCalls.length;
  ctrl.setNavCapsuleHidden(true, { persist: true, notify: true });
  assert.equal(setItemCalls.length, writesAfterClose, '已是隐藏状态再次关闭应跳过 storage.setItem');
  assert.equal(notifications.length, 1, '已隐藏态不应重复提示');
  assert.equal(visibilityChanges.length, 1);

  // 隐藏后再次触发 syncNavCapsuleGeometry 不反弹
  const geoHidden = ctrl.syncNavCapsuleGeometry();
  assert.deepEqual(geoHidden, { visible: false, rightPx: 12, reason: 'user-closed' });
  assert.equal(capsule.hidden, true);

  // 隐藏胶囊后，Alt+[ / Alt+] / Alt+B 快捷键仍保持可用
  assert.equal(ctrl.handleKeyDown(makeKeyEvent({ key: '[', code: 'BracketLeft', altKey: true })), true);
  assert.equal(jumped[jumped.length - 1].stepIndex, 0);
  assert.equal(ctrl.handleKeyDown(makeKeyEvent({ key: ']', code: 'BracketRight', altKey: true })), true);
  assert.equal(jumped[jumped.length - 1].stepIndex, 8);
  assert.equal(ctrl.handleKeyDown(makeKeyEvent({ key: 'b', code: 'KeyB', altKey: true })), true);
  assert.equal(ctrl.getBookmarks('sess-nav-close').length, 1);

  // 重建控制器实例：持久化态首帧即隐藏不反弹
  ctrl.dispose();
  const ctrlReloaded = createCtrl();
  ctrlReloaded.start();
  const reloadedCap = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.ok(reloadedCap);
  assert.equal(reloadedCap.hidden, true);
  assert.equal(reloadedCap.getAttribute('data-ag-nav-hidden-reason'), 'user-closed');
  assert.equal(ctrlReloaded.isNavCapsuleHidden(), true);
  assert.equal(ctrlReloaded.isNavCapsuleVisible(), false);
  assert.deepEqual(ctrlReloaded.syncNavCapsuleGeometry(), { visible: false, rightPx: 12, reason: 'user-closed' });

  // Ctrl+K 搜索并执行 nav.toggleCapsule 一键恢复并重算几何位置，自动关闭面板且不弹关闭提示
  const matched = rendererMod.filterCommands('导航', { lang: 'zh-CN' });
  assert.ok(matched.some((c) => c.id === 'nav.toggleCapsule'));
  ctrlReloaded.openPalette();
  ctrlReloaded.setPaletteInput('>导航');
  const toggleCmd = ctrlReloaded.getPaletteState().commandItems.find((c) => c.id === 'nav.toggleCapsule');
  assert.ok(toggleCmd, '命令面板应能搜索到 nav.toggleCapsule');
  const execToggle = ctrlReloaded.executeCommand('nav.toggleCapsule');
  assert.equal(execToggle.ok, true);
  assert.equal(execToggle.result.visible, true);
  assert.equal(ctrlReloaded.getPaletteState().open, false, '执行后应自动关闭命令面板');
  assert.equal(reloadedCap.hidden, false);
  assert.equal(reloadedCap.getAttribute('data-ag-nav-hidden-reason'), null);
  assert.equal(reloadedCap.style.right, '312px', '恢复后应重新计算并应用 right 偏移');
  assert.equal(trackedStorage.getItem(rendererMod.NAV_CAPSULE_HIDDEN_STORAGE_KEY), '0');
  assert.equal(notifications.length, 1, '通过 Ctrl+K 恢复不应触发关闭提示');

  ctrlReloaded.dispose();
});

test('导航胶囊兼容外部开关、语言动态切换与 doc.hidden 后台静默保护', () => {
  const { doc } = createFakeDom();
  const rafQueue = [];
  const winListeners = new Map();
  doc.hidden = false;
  doc.defaultView = {
    innerWidth: 1280,
    requestAnimationFrame(fn) {
      rafQueue.push(fn);
      return rafQueue.length;
    },
    cancelAnimationFrame() { },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
  };
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.getBoundingClientRect = () => ({ left: 240, top: 40, right: 1000, bottom: 860, width: 760, height: 820 });
  doc.body.appendChild(convView);

  let enabled = false;
  let currentLang = 'en';
  const ctrl = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    storage: createMemoryStorage(),
    env: { AG_METER_TEST_MODE: '1' },
    observeChatDom: false,
    getLang: () => currentLang,
    isNavCapsuleEnabled: () => enabled
  });
  ctrl.start();

  const cap = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.ok(cap);
  assert.equal(cap.hidden, true, '外部开关为 false 时首帧应保持隐藏');
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  assert.equal(ctrl.isNavCapsuleVisible(), false);
  assert.equal(ctrl.isNavCapsuleHidden(), true);
  assert.deepEqual(ctrl.syncNavCapsuleGeometry(), { visible: false, rightPx: 12, reason: 'disabled' });

  // 外部开关为 false 时调用 setNavCapsuleVisible(true) / toggleNavCapsule() 不得越权显示
  const blockedShow = ctrl.setNavCapsuleVisible(true, { persist: false });
  assert.equal(blockedShow.visible, false);
  assert.equal(blockedShow.reason, 'disabled');
  assert.equal(cap.hidden, true);
  assert.equal(cap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  const blockedToggle1 = ctrl.toggleNavCapsule({ persist: false });
  assert.equal(blockedToggle1.visible, false);
  assert.equal(blockedToggle1.reason, 'disabled');
  assert.equal(cap.hidden, true);
  // 还原用户隐藏态为 false，验证外部开关恢复后自动恢复显示
  ctrl.setNavCapsuleHidden(false, { persist: false });

  // 外部开关恢复为 true 且用户未关闭时自动可显示
  enabled = true;
  const geoEnabled = ctrl.syncNavCapsuleGeometry();
  assert.equal(geoEnabled.visible, true);
  assert.equal(cap.hidden, false);
  assert.equal(ctrl.isNavCapsuleVisible(), true);
  assert.equal(ctrl.isNavCapsuleHidden(), false);

  // opts === null 安全防御：不抛 TypeError 且状态正确切换
  const nullHide = ctrl.setNavCapsuleHidden(true, null);
  assert.equal(nullHide.ok, true);
  assert.equal(nullHide.visible, false);
  assert.equal(cap.hidden, true);
  const nullShow = ctrl.setNavCapsuleVisible(true, null);
  assert.equal(nullShow.ok, true);
  assert.equal(nullShow.visible, true);
  assert.equal(cap.hidden, false);
  const nullToggleOff = ctrl.toggleNavCapsule(null);
  assert.equal(nullToggleOff.ok, true);
  assert.equal(nullToggleOff.visible, false);
  const nullToggleOn = ctrl.toggleNavCapsule(null);
  assert.equal(nullToggleOn.ok, true);
  assert.equal(nullToggleOn.visible, true);

  // setNavCapsuleVisible 切换可见与隐藏
  const hideRes = ctrl.setNavCapsuleVisible(false, { persist: true });
  assert.equal(hideRes.visible, false);
  assert.equal(cap.hidden, true);
  const showRes = ctrl.setNavCapsuleVisible(true, { persist: true });
  assert.equal(showRes.visible, true);
  assert.equal(cap.hidden, false);

  // 调用 ctrl.refreshLang() 直接即时更新浮条全部 4 个按钮文案
  const prevBtn = cap.querySelector('[data-ag-nav-action="prev"]');
  const nextBtn = cap.querySelector('[data-ag-nav-action="next"]');
  const bookmarksBtn = cap.querySelector('[data-ag-nav-action="bookmarks"]');
  const closeBtn = cap.querySelector('[data-ag-nav-action="close"]');
  assert.equal(prevBtn.getAttribute('title'), 'Previous question');
  assert.equal(nextBtn.getAttribute('title'), 'Next question');
  assert.equal(bookmarksBtn.getAttribute('title'), 'Bookmarks');
  assert.equal(closeBtn.getAttribute('title'), 'Hide navigation bar (restore via Ctrl+K)');
  assert.ok(closeBtn.innerHTML.includes('<span>Close</span>'));

  currentLang = 'zh-CN';
  assert.equal(typeof ctrl.refreshLang, 'function');
  ctrl.refreshLang();
  assert.equal(prevBtn.getAttribute('title'), '上一提问');
  assert.equal(prevBtn.getAttribute('aria-label'), '上一提问');
  assert.ok(prevBtn.innerHTML.includes('<span>上一提问</span>'));
  assert.equal(nextBtn.getAttribute('title'), '下一提问');
  assert.equal(nextBtn.getAttribute('aria-label'), '下一提问');
  assert.ok(nextBtn.innerHTML.includes('<span>下一提问</span>'));
  assert.equal(bookmarksBtn.getAttribute('title'), '书签');
  assert.equal(bookmarksBtn.getAttribute('aria-label'), '书签');
  assert.ok(bookmarksBtn.innerHTML.includes('<span>书签</span>'));
  assert.equal(closeBtn.getAttribute('title'), '隐藏右侧导航浮条（可按 Ctrl+K 恢复）');
  assert.equal(closeBtn.getAttribute('aria-label'), '隐藏右侧导航浮条（可按 Ctrl+K 恢复）');
  assert.ok(closeBtn.innerHTML.includes('<span>关闭</span>'));

  // doc.hidden === true 时跳过 requestAnimationFrame 几何重算
  rafQueue.length = 0;
  doc.hidden = true;
  for (const fn of (winListeners.get('resize') || []).slice()) fn();
  assert.equal(rafQueue.length, 0, '页面处于后台 doc.hidden=true 时应跳过 rAF 几何重算');

  doc.hidden = false;
  for (const fn of (winListeners.get('resize') || []).slice()) fn();
  assert.equal(rafQueue.length, 1, '页面回到前台后应正常调度 rAF 几何重算');

  // storage.getItem / setItem 抛错容错：初始化与关闭/恢复不崩且 UI 正常切换
  ctrl.dispose();
  const throwingStorage = {
    getItem() { throw new Error('storage read blocked'); },
    setItem() { throw new Error('storage write quota exceeded'); },
    removeItem() { throw new Error('storage remove blocked'); }
  };
  const resilientCtrl = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    storage: throwingStorage,
    env: { AG_METER_TEST_MODE: '1' },
    observeChatDom: false
  });
  resilientCtrl.start();
  const resilientCap = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.ok(resilientCap);
  assert.equal(resilientCap.hidden, false, 'storage.getItem 抛错时应安全回退为默认显示');
  const resilientHide = resilientCtrl.setNavCapsuleHidden(true, { persist: true });
  assert.equal(resilientHide.ok, true);
  assert.equal(resilientHide.persisted, false);
  assert.equal(resilientCap.hidden, true);
  const resilientShow = resilientCtrl.setNavCapsuleVisible(true, { persist: true });
  assert.equal(resilientShow.ok, true);
  assert.equal(resilientCap.hidden, false);
  resilientCtrl.dispose();

  // 静态选项 showNavCapsule: false 同样生效
  const disabledCtrl = rendererMod.createCommandPaletteAndNavController({
    document: doc,
    storage: createMemoryStorage(),
    env: { AG_METER_TEST_MODE: '1' },
    observeChatDom: false,
    showNavCapsule: false
  });
  disabledCtrl.start();
  const disabledCap = doc.querySelector('[data-ag-nav-capsule="1"]');
  assert.equal(disabledCap.hidden, true);
  assert.equal(disabledCap.getAttribute('data-ag-nav-hidden-reason'), 'disabled');
  disabledCtrl.dispose();
});
