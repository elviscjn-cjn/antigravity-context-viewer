'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const speedCompareMod = require('../src/renderer/model-speed-compare');
const insightsMod = require('../src/renderer/insights-and-views');

/**
 * 轻量可解析 DOM 模拟器：支持 innerHTML 写入后的 querySelector / querySelectorAll / closest / 事件委托 / RAF 与全局监听计数。
 */
function createRichMockDom(opts = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  let rafSeq = 1;
  const activeRafs = new Map();
  let viewportWidth = Number(opts.width || 1280);

  class MockClassList {
    constructor(el) { this.el = el; }
    _list() { return String(this.el._attrs.class || '').split(/\s+/).filter(Boolean); }
    _save(arr) { this.el._attrs.class = Array.from(new Set(arr)).join(' '); }
    add(...cls) { this._save([...this._list(), ...cls]); }
    remove(...cls) { const rm = new Set(cls); this._save(this._list().filter((c) => !rm.has(c))); }
    toggle(c, force) {
      const has = this._list().includes(c);
      const next = force !== undefined ? Boolean(force) : !has;
      if (next) this.add(c);
      else this.remove(c);
      return next;
    }
    contains(c) { return this._list().includes(c); }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = {};
      this.children = [];
      this.parentElement = null;
      this._textContent = '';
      this._innerHTML = '';
      this.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = String(v); },
        getPropertyValue(k) { return this._props[k] || ''; },
        removeProperty(k) { delete this._props[k]; }
      };
      this.dataset = {};
      this.hidden = false;
      this.value = '';
      this.checked = false;
      this.scrollTop = 0;
      this.scrollHeight = 600;
      this.clientHeight = 600;
      this.clientWidth = viewportWidth;
      this.offsetWidth = 220;
      this.offsetHeight = 64;
      this._listeners = new Map();
      this.classList = new MockClassList(this);
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v || ''); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this._attrs.class = String(v || ''); }
    get firstChild() { return this.children[0] || null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get textContent() {
      if (this.children.length) {
        return (this._textContent || '') + this.children.map((c) => c.textContent).join('');
      }
      return this._textContent;
    }
    set textContent(v) {
      this.children = [];
      this._innerHTML = '';
      this._textContent = String(v == null ? '' : v);
    }
    get innerHTML() {
      return this._innerHTML || serializeChildren(this);
    }
    set innerHTML(html) {
      this._innerHTML = String(html == null ? '' : html);
      this.children = [];
      this._textContent = '';
      parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(k, v) {
      this._attrs[String(k)] = String(v);
      if (k === 'value') this.value = String(v);
      if (k === 'checked') this.checked = true;
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
    }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); }
    removeAttribute(k) { delete this._attrs[k]; }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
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
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      return matchSelector(this, sel);
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = {
        type: ev?.type || 'click',
        target: ev?.target || this,
        currentTarget: this,
        clientX: ev?.clientX ?? 200,
        clientY: ev?.clientY ?? 200,
        key: ev?.key || '',
        bubbles: ev?.bubbles !== false,
        stopPropagation() { this._stopped = true; },
        preventDefault() { this._prevented = true; },
        ...ev
      };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const set = cur._listeners.get(event.type);
        if (set) {
          for (const fn of Array.from(set)) fn(event);
        }
        if (event._stopped || !event.bubbles) break;
        cur = cur.parentElement;
      }
      return true;
    }
    click() {
      if (this.tagName === 'INPUT' && this.getAttribute('type') === 'checkbox') {
        this.checked = !this.checked;
        this.dispatchEvent({ type: 'change', target: this });
        return;
      }
      this.dispatchEvent({ type: 'click', target: this });
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: this.clientWidth || viewportWidth, bottom: 500, width: this.clientWidth || viewportWidth, height: 500 };
    }
    focus() { this.ownerDocument.activeElement = this; }
    select() {}
  }

  function serializeChildren(el) {
    return el.children.map((c) => {
      const attrs = Object.entries(c._attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
      return `<${c.tagName.toLowerCase()}${attrs}>${c.children.length ? serializeChildren(c) : c._textContent}</${c.tagName.toLowerCase()}>`;
    }).join('');
  }

  function decodeHtmlEntities(s) {
    return String(s || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function parseHtmlInto(root, html, ownerDocument) {
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)((?:\s+[^<>'"=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'line', 'circle', 'rect', 'polygon', 'polyline']);
    const stack = [root];
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const tag = m[2];
        const attrStr = m[3] || '';
        const selfClose = Boolean(m[4]) || voidTags.has(tag.toLowerCase());
        const node = new MockElement(tag, ownerDocument);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const ak = am[1];
          const av = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
          node.setAttribute(ak, decodeHtmlEntities(av));
        }
        top.appendChild(node);
        if (!selfClose) stack.push(node);
      } else if (m[5]) {
        const txt = decodeHtmlEntities(m[5]);
        if (txt) {
          top._textContent = (top._textContent || '') + txt;
        }
      }
    }
  }

  function matchSingleSelector(el, rawSel) {
    const sel = rawSel.trim();
    if (!sel) return false;
    // 组合选择器支持后代
    if (/\s+/.test(sel)) {
      const parts = sel.split(/\s+/).filter(Boolean);
      if (!matchSingleSelector(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        let found = false;
        while (cur) {
          if (matchSingleSelector(cur, parts[i])) {
            found = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!found) return false;
      }
      return true;
    }
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const partRe = /#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|\[([a-zA-Z0-9_:-]+)(?:="([^"]*)"|='([^']*)'|=([^\]]+))?\]/g;
    let pm;
    while ((pm = partRe.exec(rest)) !== null) {
      if (pm[1]) {
        if (el.id !== pm[1]) return false;
      } else if (pm[2]) {
        if (!el.classList.contains(pm[2])) return false;
      } else if (pm[3]) {
        const attrKey = pm[3];
        if (!el.hasAttribute(attrKey)) return false;
        const expected = pm[4] !== undefined ? pm[4] : (pm[5] !== undefined ? pm[5] : pm[6]);
        if (expected !== undefined && el.getAttribute(attrKey) !== expected) return false;
      }
    }
    return true;
  }

  function matchSelector(el, selector) {
    return String(selector || '')
      .split(',')
      .some((part) => matchSingleSelector(el, part));
  }

  const doc = {
    activeElement: null,
    createElement(tag) { return new MockElement(tag, doc); },
    createElementNS(_ns, tag) { return new MockElement(tag, doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    execCommand() { return true; }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: viewportWidth,
    innerHeight: 900,
    performance: { now: () => Date.now() },
    navigator: {
      clipboard: {
        lastWritten: '',
        writeText(text) {
          this.lastWritten = String(text);
          return Promise.resolve();
        }
      }
    },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) {
        for (const fn of Array.from(set)) fn(ev);
      }
    },
    requestAnimationFrame(cb) {
      const id = rafSeq++;
      activeRafs.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      activeRafs.delete(id);
    },
    getComputedStyle() {
      return { getPropertyValue: () => '', backgroundColor: 'rgb(24, 24, 24)' };
    },
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout
  };
  doc.defaultView = win;

  return {
    doc,
    win,
    getWinListenerCount(type) {
      if (type) return winListeners.get(type)?.size || 0;
      let total = 0;
      for (const s of winListeners.values()) total += s.size;
      return total;
    },
    getActiveRafCount() { return activeRafs.size; },
    stepRaf(nowMs) {
      const entries = Array.from(activeRafs.entries());
      activeRafs.clear();
      for (const [, cb] of entries) cb(nowMs);
    },
    setWidth(w) {
      viewportWidth = w;
      win.innerWidth = w;
      doc.body.clientWidth = w;
    }
  };
}

function buildMixedLedgerSamples() {
  return [
    // 顶层活跃速度字段（含思考与正文细分）
    {
      callId: 'c-top-1',
      source: 'desktop',
      accountScopeKey: 'acct_1',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon (High)',
      effort: 'High',
      inputTokens: 4200,
      cacheReadTokens: 18000,
      outputTokens: 1200,
      thinkingTokens: 450,
      responseTokens: 750,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T09:15:00Z'),
      ttftSec: 5.2,
      streamingSec: 8.0,
      durationSec: 13.2,
      tps: 90.9,
      streamingTps: 150.0
    },
    // 瞬时批吐缓存离群样本（streamingSec < 0.25s 且 streamingTps = 4582.8，需安全保护不拉爆图面）
    {
      callId: 'c-top-burst',
      source: 'desktop',
      accountScopeKey: 'acct_1',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon (High)',
      effort: 'High',
      inputTokens: 2195,
      cacheReadTokens: 212900,
      outputTokens: 492,
      thinkingTokens: 120,
      responseTokens: 372,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T13:58:43Z'),
      ttftSec: 8.0576,
      streamingSec: 0.1074,
      durationSec: 8.165,
      tps: 60.3,
      streamingTps: 4582.8
    },
    // 历史归档 speedArchive.* 字段（同名模型不同别名 gemini-4-neon-high，必须与上面合并归组）
    {
      callId: 'c-arch-1',
      source: 'desktop',
      accountScopeKey: 'acct_1',
      model: 'gemini-4-neon-high',
      modelKey: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon (High)',
      inputTokens: 3500,
      cacheReadTokens: 140000,
      outputTokens: 1000,
      thinkingTokens: 0,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T12:01:00Z'),
      speedArchive: {
        durationSec: 14.0,
        ttftSec: 6.0,
        streamingSec: 8.0,
        tps: 71.4,
        streamingTps: 125.0
      }
    },
    // 同家族中档位
    {
      callId: 'c-neon-med-1',
      source: 'desktop',
      accountScopeKey: 'acct_1',
      model: 'Gemini 4 Neon (Medium)',
      modelKey: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon (Medium)',
      effort: 'Medium',
      inputTokens: 3000,
      cacheReadTokens: 9000,
      outputTokens: 800,
      date: '2026-12-03',
      timestamp: Date.parse('2026-12-03T10:20:00Z'),
      ttftSec: 2.8,
      streamingSec: 4.5,
      durationSec: 7.3,
      tps: 109.6,
      streamingTps: 177.8
    },
    {
      callId: 'c-neon-low-1',
      source: 'desktop',
      accountScopeKey: 'acct_2',
      model: 'Gemini 4 Neon (Low)',
      modelKey: 'gemini-4-neon',
      modelLabel: 'Gemini 4 Neon (Low)',
      effort: 'Low',
      inputTokens: 2000,
      cacheReadTokens: 45000,
      outputTokens: 600,
      date: '2026-12-03',
      timestamp: Date.parse('2026-12-03T21:10:00Z'),
      speedArchive: {
        durationSec: 4.1,
        ttftSec: 1.1,
        streamingSec: 3.0,
        tps: 146.3,
        streamingTps: 200.0
      }
    },
    // 另一家族（含 6 条样本用于双峰/KDE 检验）
    ...[60, 62, 65, 118, 122, 125].map((stps, idx) => ({
      callId: `c-claude-${idx}`,
      source: 'desktop',
      accountScopeKey: idx % 2 === 0 ? 'acct_1' : 'acct_2',
      model: 'Claude Sonnet 4.6 (High)',
      modelKey: 'claude-sonnet-4.6',
      modelLabel: 'Claude Sonnet 4.6 (High)',
      effort: 'High',
      inputTokens: 5000 + idx * 12000,
      cacheReadTokens: 10000 + idx * 15000,
      outputTokens: 900,
      thinkingTokens: 300,
      responseTokens: 600,
      date: idx < 4 ? '2026-12-04' : '2026-11-20',
      timestamp: Date.parse(idx < 4 ? `2026-12-04T0${idx + 1}:10:00Z` : '2026-11-20T15:00:00Z'),
      ttftSec: 2.1 + idx * 0.25,
      streamingSec: Number((900 / stps).toFixed(3)),
      durationSec: Number((2.1 + idx * 0.25 + 900 / stps).toFixed(3)),
      tps: Number((900 / (2.1 + idx * 0.25 + 900 / stps)).toFixed(1)),
      streamingTps: stps
    })),
    // CLI 历史调用：缺少任何速度字段（用于验证缺字段提示与筛选统计）
    {
      callId: 'c-cli-nospeed-1',
      source: 'cli',
      accountScopeKey: 'unattributed',
      model: 'gemini-3.8-flash-high',
      modelKey: 'gemini-3.8-flash',
      inputTokens: 2613,
      cacheReadTokens: 227070,
      outputTokens: 539,
      date: '2026-11-21',
      timestamp: Date.parse('2026-11-20T22:35:18Z')
    }
  ];
}

test('1. 侧栏改名为「上下文汇总」且唯一入口，同页顶部双标签默认进总览并保持原总览与返回导航可用', () => {
  assert.equal(insightsMod.getInsightsCopy('zh-CN').sidebarNavLabel, '上下文汇总');
  assert.equal(insightsMod.getInsightsCopy('zh-CN').pageTitle, '上下文汇总');
  assert.equal(insightsMod.getInsightsCopy('zh-TW').sidebarNavLabel, '上下文彙總');
  assert.equal(insightsMod.getInsightsCopy('zh-TW').pageTitle, '上下文彙總');
  assert.equal(insightsMod.getInsightsCopy('en').sidebarNavLabel, 'Context Summary');
  assert.equal(insightsMod.getInsightsCopy('en').pageTitle, 'Context Summary');

  const { doc, win } = createRichMockDom();
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const mainArea = doc.createElement('main');
  mainArea.setAttribute('data-testid', 'main-content');
  doc.body.appendChild(sidebar);
  doc.body.appendChild(mainArea);

  const samples = buildMixedLedgerSamples();
  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: {
      dailyMap: { '2026-12-04': { total: 400000, input: 30000, cache: 350000, output: 20000, steps: 10 } },
      crossSessionInsights: {
        sessionArchives: [{ sessionId: 'sess-1', title: '测试会话', date: '2026-12-04', totalTokens: 400000, callCount: 10, source: 'desktop' }]
      },
      samples
    }
  });

  assert.equal(ctrl.syncMount('zh-CN'), true);
  // 侧栏仅保留此一个入口
  const sidebarEntries = sidebar.querySelectorAll('[data-ag-sidebar-insights="true"]');
  assert.equal(sidebarEntries.length, 1);
  assert.equal(sidebarEntries[0].textContent, '上下文汇总');

  // 默认打开进入「用量总览」
  ctrl.openContextDetails();
  const pageEl = ctrl.getPageEl();
  assert.equal(pageEl.hidden, false);
  const overviewTab = pageEl.querySelector('[data-ag-ci-tab="overview"]');
  const compareTab = pageEl.querySelector('[data-ag-ci-tab="compare"]');
  assert.ok(overviewTab && compareTab, '顶部必须渲染用量总览与模型横向比较两标签');
  assert.equal(overviewTab.textContent, '用量总览');
  assert.equal(compareTab.textContent, '模型横向比较');
  assert.equal(overviewTab.getAttribute('aria-selected'), 'true');
  assert.equal(compareTab.getAttribute('aria-selected'), 'false');
  assert.ok(pageEl.querySelector('[data-ag-ci-7d-chart="true"]'), '默认用量总览图表应保持可用');
  assert.ok(pageEl.querySelector('.ag-ci-session-row'), '默认用量总览会话列表应保持可用');

  // 切换到「模型横向比较」
  compareTab.click();
  assert.equal(ctrl.getState().activeTab, 'compare');
  assert.ok(pageEl.querySelector('[data-ag-model-speed-compare="true"]'), '切至模型横向比较后应挂载比较模块');
  assert.ok(ctrl.getModelSpeedCompareCtrl(), '控制器应持有活跃比较实例');
  const thumb = pageEl.querySelector('[data-spd-date-handle="end"]');
  ctrl.getModelSpeedCompareCtrl().setDateRange('custom','2026-12-01','2026-12-04');
  assert.ok(pageEl.querySelector('[data-spd-date-handle="end"]') === thumb);
  assert.equal(ctrl.getState().dateRange, 'custom');
  assert.equal(pageEl.querySelector('[data-om-date-range-chip]').textContent, '2026-12-01 → 2026-12-04');

  // 切回「用量总览」并验证旧比较实例已销毁清理
  pageEl.querySelector('[data-ag-ci-tab="overview"]').click();
  assert.equal(ctrl.getState().activeTab, 'overview');
  assert.equal(ctrl.getState().dateRange, 'custom');
  assert.equal(ctrl.getModelSpeedCompareCtrl(), null, '切回总览后必须销毁比较实例');
  assert.ok(pageEl.querySelector('[data-ag-ci-7d-chart="true"]'), '切回总览后图表应完整恢复');

  // 返回导航按钮保持可用
  pageEl.querySelector('[data-ag-ci-action="back"]').click();
  assert.equal(pageEl.hidden, true, '点击返回对话应正常关闭上下文汇总页');
  ctrl.destroy();
});

test('2. 同时兼容顶层速度字段与 speedArchive.* 归档字段、瞬时批吐保护与缺字段显示「数据不足」', () => {
  const normalized = speedCompareMod.collectSpeedLedgerRecords({ samples: buildMixedLedgerSamples() });
  assert.equal(normalized.length, 12);

  const topRec = normalized.find((r) => r.callId === 'c-top-1');
  const burstRec = normalized.find((r) => r.callId === 'c-top-burst');
  const archRec = normalized.find((r) => r.callId === 'c-arch-1');
  const cliRec = normalized.find((r) => r.callId === 'c-cli-nospeed-1');

  assert.equal(topRec.speedFieldSource, 'top-level');
  assert.equal(topRec.ttftSec, 5.2);
  assert.equal(topRec.streamingSec, 8.0);
  assert.equal(topRec.streamingTps, 150.0);
  assert.equal(topRec.thinkingTokens, 450);
  assert.equal(topRec.responseTokens, 750);

  assert.equal(burstRec.isBurstStream, true, '极短流式 4582.8 tok/s 应被识别为瞬时批吐并排除纯流式离群');
  assert.equal(burstRec.streamingTps, null, '批吐离群在纯流式口径下置 null，严禁用端到端速率回填');
  assert.equal(burstRec.tps, 60.3, '端到端速率 60.3 应独立保留');

  assert.equal(archRec.speedFieldSource, 'speed-archive');
  assert.equal(archRec.ttftSec, 6.0);
  assert.equal(archRec.streamingSec, 8.0);
  assert.equal(archRec.streamingTps, 125.0);
  assert.equal(archRec.id, topRec.id, '归档别名 gemini-4-neon-high 与顶层 Gemini 4 Neon (High) 必须归一化为同一模型');

  assert.equal(cliRec.hasSpeedData, false);
  assert.equal(cliRec.speedFieldSource, 'none');

  // 只筛选 CLI（全无速度字段）时明确显示「数据不足」
  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: normalized,
    filters: { source: 'cli' }
  });
  assert.equal(cmp.getState().modelCount, 0);
  assert.equal(cmp.getState().meta.filteredRecords, 1);
  assert.equal(cmp.getState().meta.validSpeedSamples, 0);
  assert.equal(cmp.getState().meta.missingSpeedSamples, 1);
  assert.ok(host.querySelector('[data-spd-insufficient="true"]'), '全缺失速度字段时必须渲染数据不足面板');
  assert.ok(host.textContent.includes('数据不足'));
  cmp.destroy();
});

test('3. 8 个分析视角逐项断言、基准切换、筛选前后样本变化、宽窄屏切换与 Markdown 导出', () => {
  const { doc, win } = createRichMockDom({ width: 1280 });
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const exportedMds = [];
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMixedLedgerSamples(),
    filters: { dateRange: 'all', source: 'all', accountScope: 'all', todayStr: '2026-12-04' },
    onExportMarkdown: (md) => exportedMds.push(md)
  });

  // 默认首屏直接展开多维对比导航，宽屏展示 4 组维度分段控制
  assert.equal(cmp.getState().effectiveLayout, 'wide');
  assert.ok(host.querySelector('[data-spd-hero="true"]'), '首屏必须渲染本机实测速览');
  const viewIds = speedCompareMod.ALL_VIEW_IDS;
  assert.equal(viewIds.length, 8, '必须完整包含 8 个视角');
  for (const vid of viewIds) {
    cmp.setView(vid);
    assert.equal(cmp.getState().view, vid);
    const viewCard = host.querySelector(`[data-spd-view="${vid}"]`);
    assert.ok(viewCard, `视角 ${vid} 必须成功渲染`);
    assert.doesNotMatch(viewCard.innerHTML, /\bNaN\b|\bInfinity\b/, `视角 ${vid} 不得出现 NaN 或 Infinity`);
    if (['quadrant','crossover','matrix'].includes(vid)) assert.ok(viewCard.querySelector('.ag-spd-chart'));
  }
  cmp.setView('matrix');
  host.querySelector('[data-spd-act="set-opt"][data-key="dumbMode"][data-val="field"]').click();
  assert.ok(host.querySelector('[data-spd-dumb-base]'));
  // 基准切换校验
  const stBeforeBase = cmp.getState();
  assert.ok(stBeforeBase.selectedIds.length >= 2);
  const secondId = stBeforeBase.selectedIds[1];
  cmp.setBaseline(secondId);
  assert.equal(cmp.getState().baselineId, secondId, '点击切换基准后应更新 baselineId');

  // Markdown 导出校验
  cmp.setView('scorecard');
  const md = cmp.exportMarkdown();
  assert.ok(md.includes('| 排名 |') && md.includes('Gemini 4 Neon'), 'Markdown 导出必须包含表头与真实模型行');
  assert.equal(exportedMds.length, 1);

  // 筛选接通前后样本数变化校验
  const beforeMeta = cmp.getState().meta;
  assert.equal(beforeMeta.filteredRecords, 12);
  assert.equal(beforeMeta.validSpeedSamples, 11);
  cmp.update({ filters: { dateRange: '7d', source: 'desktop', accountScope: 'acct_1', todayStr: '2026-12-04' } });
  const afterMeta = cmp.getState().meta;
  assert.ok(afterMeta.filteredRecords < beforeMeta.filteredRecords, '日期/来源/账号筛选后调用数应缩小');
  assert.equal(afterMeta.validSpeedSamples, 6, 'acct_1 + desktop + 近 7 天应精确命中 6 条有效速度样本');

  // 窄屏紧凑切换校验
  cmp.update({ layoutMode: 'compact' });
  assert.equal(cmp.getState().effectiveLayout, 'compact');
  assert.equal(host.querySelector('[data-ag-model-speed-compare]').getAttribute('data-layout'), 'compact');
  assert.equal(host.querySelectorAll('[data-stage-view]').length,8);

  cmp.destroy();
});

test('4. 真实 0 选态绝不自动回填（含筛选更新后仍维持 0 选）', () => {
  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMixedLedgerSamples()
  });
  assert.ok(cmp.getState().selectedIds.length > 0);

  // 清空对比池
  cmp.applyPreset('clear');
  assert.deepEqual(cmp.getState().selectedIds, []);
  assert.equal(cmp.getState().userClearedSelection, true);
  assert.equal(cmp.getState().baselineId, null);
  assert.ok(host.querySelector('[data-spd-empty-selection="true"]'), '清空后必须展示 0 选空态引导');
  assert.ok(host.querySelector('[data-spd-pool-badge]').textContent.includes('已选 0 款'));

  // 再次触发筛选更新，不得自动回填默认模型
  cmp.update({ filters: { dateRange: 'all', source: 'desktop' } });
  assert.deepEqual(cmp.getState().selectedIds, [], '用户主动清空后刷新筛选严禁回填默认模型');
  assert.ok(host.querySelector('[data-spd-empty-selection="true"]'));

  // 逐个删除最后 1 个模型也进入真实 0 选态
  cmp.applyPreset('all');
  const ids = cmp.getState().selectedIds.slice();
  for (const id of ids) cmp.toggleModel(id);
  assert.deepEqual(cmp.getState().selectedIds, []);
  assert.equal(cmp.getState().userClearedSelection, true);
  cmp.destroy();
});

test('5. 稀疏样本安全兜底（n=1 / n=2 / 缺失 contextTokens / 单档位家族）', () => {
  const sparseRecords = [
    {
      callId: 'sp-1',
      source: 'desktop',
      model: 'Sparse Alpha (High)',
      modelKey: 'sparse-alpha',
      effort: 'High',
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 300,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T08:00:00Z'),
      ttftSec: 1.5,
      streamingSec: 3.0,
      durationSec: 4.5,
      tps: 66.7,
      streamingTps: 100.0
    },
    {
      callId: 'sp-2a',
      source: 'desktop',
      model: 'Sparse Beta (High)',
      modelKey: 'sparse-beta',
      effort: 'High',
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 200,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T09:00:00Z'),
      speedArchive: { ttftSec: 2.2, streamingSec: 2.5, durationSec: 4.7, tps: 42.6, streamingTps: 80.0 }
    },
    {
      callId: 'sp-2b',
      source: 'desktop',
      model: 'Sparse Beta (High)',
      modelKey: 'sparse-beta',
      effort: 'High',
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 240,
      date: '2026-12-04',
      timestamp: Date.parse('2026-12-04T09:05:00Z'),
      speedArchive: { ttftSec: 2.6, streamingSec: 3.0, durationSec: 5.6, tps: 42.9, streamingTps: 80.0 }
    }
  ];

  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: sparseRecords
  });

  for (const vid of speedCompareMod.ALL_VIEW_IDS) {
    cmp.setView(vid);
    const html = host.querySelector(`[data-spd-view="${vid}"]`)?.innerHTML || '';
    assert.ok(html.length > 0, `稀疏样本下视角 ${vid} 必须可正常渲染`);
    assert.doesNotMatch(html, /\bNaN\b|\bInfinity\b/, `稀疏样本下视角 ${vid} 严禁出现 NaN / Infinity`);
  }
  // 缺失 contextTokens 时，ctxscale 必须明确提示无上下文分桶数据，不画假曲线
  cmp.setView('ctxscale');
  assert.ok(host.querySelector('[data-spd-ctx-empty="true"]'), '无上下文体量字段时应展示无上下文分桶提示');
  cmp.destroy();
});

test('6. 15 个以上模型（18 款）横向渲染无上限截断且调色板无紫色', () => {
  const manyRecords = [];
  const tiers = ['Low', 'Medium', 'High'];
  for (let i = 0; i < 18; i++) {
    const fam = `Model Family ${String(i + 1).padStart(2, '0')}`;
    const tier = tiers[i % tiers.length];
    for (let k = 0; k < 4; k++) {
      manyRecords.push({
        callId: `m18-${i}-${k}`,
        source: 'desktop',
        accountScopeKey: 'acct_1',
        model: `${fam} (${tier})`,
        modelKey: `family-${i + 1}`,
        effort: tier,
        inputTokens: 4000 + k * 22000,
        cacheReadTokens: 12000 + k * 30000,
        outputTokens: 600 + k * 150,
        date: '2026-12-04',
        timestamp: Date.parse(`2026-12-04T${String((i + k) % 24).padStart(2, '0')}:15:00Z`),
        ttftSec: Number((0.9 + (i % 7) * 0.6 + k * 0.15).toFixed(2)),
        streamingSec: Number((6 + (i % 5) * 1.4).toFixed(2)),
        durationSec: Number((7 + (i % 7) * 0.6 + (i % 5) * 1.4).toFixed(2)),
        tps: Number((45 + (i * 5) % 85).toFixed(1)),
        streamingTps: Number((62 + (i * 7) % 110).toFixed(1))
      });
    }
  }

  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: manyRecords
  });

  cmp.applyPreset('all');
  assert.equal(cmp.getState().modelCount, 18);
  assert.equal(cmp.getState().selectedIds.length, 18, '全选应解除上限，完整选中全部 18 款模型');

  for (const vid of speedCompareMod.ALL_VIEW_IDS) {
    cmp.setView(vid);
    const card = host.querySelector(`[data-spd-view="${vid}"]`);
    assert.ok(card, `18 模型下视角 ${vid} 必须正常渲染`);
    assert.doesNotMatch(card.innerHTML, /\bNaN\b|\bInfinity\b/);
  }

  // 检查全部 24 个扩展色相避开紫色区间 255-305
  for (let i = 0; i < 24; i++) {
    const col = speedCompareMod.getModelColor(i);
    assert.doesNotMatch(col, /#8b5cf6|#a855f7|#9333ea/i);
    const hm = /^hsl\((\d+)/i.exec(col);
    if (hm) {
      const hue = Number(hm[1]);
      assert.ok(hue < 255 || hue > 305, `扩展色相不得落入紫色区间，实得 ${col}`);
    }
  }
  cmp.destroy();
});

test('7. 生命周期与销毁清理零残留（crossover 全局监听与 waterfall RAF 100% 释放）', () => {
  const dom = createRichMockDom();
  const { doc, win } = dom;
  const host = doc.createElement('div');
  doc.body.appendChild(host);

  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: buildMixedLedgerSamples()
  });
  const baseWinListeners = dom.getWinListenerCount();
  assert.equal(baseWinListeners, 2, '初始化仅绑定 resize 与 keydown 两个全局监听');
  cmp.setView('crossover');
  host.querySelector('[data-plot]').dispatchEvent({type:'pointerdown',clientX:280,button:0,pointerId:7});
  assert.equal(cmp.getActiveDiagnostics().hasCrossDragCleanup, true);

  // 打开分档模型选择器浮层并验证销毁后浮层与监听 100% 清理
  cmp.openModelPicker();
  assert.equal(cmp.hasOpenPopover(), true);
  assert.ok(doc.body.querySelector('[data-spd-model-picker="true"]'));
  cmp.closeActivePopover();
  assert.equal(cmp.hasOpenPopover(), false);
  cmp.setView('leaderboard');
  cmp.setView('crossover');
  assert.equal(cmp.getActiveDiagnostics().hasCrossDragCleanup, false);
  assert.equal(dom.getWinListenerCount('mousemove'), 0);
  assert.equal(dom.getWinListenerCount('mouseup'), 0);

  cmp.toggleWaterfallRace();
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, true);
  assert.equal(dom.getActiveRafCount(), 1, '启动竞速后应有 1 个活跃 RAF');

  // 切走视图时 RAF 自动取消
  cmp.setView('quadrant');
  assert.equal(cmp.getActiveDiagnostics().wfRaceRunning, false);
  assert.equal(dom.getActiveRafCount(), 0, '切走视图后 RAF 必须归零');

  // 再次切回 waterfall 启动竞速，直接调用 destroy() 验证全部监听与动画归零
  cmp.setView('crossover');
  cmp.toggleWaterfallRace();
  assert.equal(dom.getActiveRafCount(), 1);
  cmp.destroy();

  const diag = cmp.getActiveDiagnostics();
  assert.equal(diag.disposed, true);
  assert.equal(diag.activeGlobalListeners, 0);
  assert.equal(diag.hasCrossDragCleanup, false);
  assert.equal(diag.hasWfRaf, false);
  assert.equal(diag.wfRaceRunning, false);
  assert.equal(diag.rootConnected, false);
  assert.equal(dom.getWinListenerCount(), 0, 'destroy() 后所有 window 监听必须 100% 释放');
  assert.equal(dom.getActiveRafCount(), 0, 'destroy() 后所有 RAF 必须 100% 取消');
});

test('8. 静态合规扫描：三语文案零括号、零紫色字面量、零外部 CDN', () => {
  const walk = (obj, prefix = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') {
        assert.doesNotMatch(v, /[()（）]/, `SPEED_COMPARE_I18N.${p} 禁止出现中英文括号: ${v}`);
      } else if (v && typeof v === 'object') {
        walk(v, p);
      }
    }
  };
  walk(speedCompareMod.SPEED_COMPARE_I18N);

  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'model-speed-compare.js'), 'utf8');
  assert.doesNotMatch(src, /#8b5cf6|#a855f7|#7c3aed|#9333ea|rgb\(\s*139\s*,\s*92\s*,\s*246\s*\)/i, '源码禁止出现紫色字面量');
  assert.doesNotMatch(src, /https?:\/\/(?:cdn\.|unpkg\.|cdnjs\.|fonts\.googleapis)/i, '源码禁止引入外部 CDN');

  // 验证英文与繁体渲染零中文简体残留且 14 视角均可渲染
  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmpEn = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'en',
    theme: 'light',
    records: buildMixedLedgerSamples()
  });
  for (const vid of speedCompareMod.ALL_VIEW_IDS) {
    cmpEn.setView(vid);
    const txt = host.textContent;
    assert.doesNotMatch(txt, /[\u4e00-\u9fff]/, `English 模式下视角 ${vid} 不得出现中文残留`);
  }
  cmpEn.destroy();
});

test('9. 异步账本加载回归：初始空记录挂载后 update(records) 自动选中所有可用模型，且手动清空后保持 0 选态', () => {
  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: { samples: [], speedRecords: [] }
  });
  assert.equal(cmp.getState().modelCount, 0);
  assert.equal(cmp.getState().selectedIds.length, 0);

  // 模拟真实客户端异步拉取账本后触发 update()
  cmp.update({ records: buildMixedLedgerSamples() });
  assert.ok(cmp.getState().modelCount > 0, '异步到达后应解析出真实模型池');
  assert.ok(cmp.getState().selectedIds.length > 0, '首次非空数据到达必须自动初始化默认精选对比池');

  // 用户手动清空后，再次 update() 必须尊重 0 选态，不得强行重填
  cmp.applyPreset('clear');
  assert.equal(cmp.getState().selectedIds.length, 0);
  cmp.update({ records: buildMixedLedgerSamples() });
  assert.equal(cmp.getState().selectedIds.length, 0, '用户主动清空后不得被后续 update 覆盖');
  cmp.destroy();
});

test('10. 严格本机来源过滤：保留本机桌面与本机 CLI，排除演示、远端、同步导入、他机与未知来源', () => {
  const mixed = [
    { callId: 'loc-desk', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 1.2, streamingSec: 4.0, durationSec: 5.2, tps: 96.2, streamingTps: 125 },
    { callId: 'loc-cli', source: 'cli', model: 'Gemini 4 Neon (Medium)', effort: 'Medium', date: '2026-12-05', outputTokens: 400, ttftSec: 0.9, streamingSec: 3.1, durationSec: 4.0, tps: 100, streamingTps: 129 },
    { callId: 'loc-legacy-ok', model: 'Gemini 4 Neon (Low)', effort: 'Low', date: '2026-12-05', outputTokens: 300, cascadeId: '11111111-2222-3333-4444-555555555555', ttftSec: 0.6, streamingSec: 2.0, durationSec: 2.6, tps: 115.4, streamingTps: 150 },
    { callId: 'bad-demo', source: 'desktop', isDemo: true, model: 'Demo X (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 },
    { callId: 'bad-remote', source: 'desktop', isRemote: true, locationKind: 'remote', model: 'Remote Y (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 },
    { callId: 'bad-sync', source: 'desktop', synced: true, syncSource: 'cloud', model: 'Synced Z (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 },
    { callId: 'bad-import', source: 'desktop', imported: true, model: 'Imported W (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 },
    { callId: 'bad-device', source: 'desktop', deviceId: 'other-pc-99', model: 'Other PC (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 },
    { callId: 'bad-unverified', model: 'Unknown Source Model (High)', date: '2026-12-05', outputTokens: 500, ttftSec: 0.5, streamingTps: 200 }
  ];

  const collected = speedCompareMod.collectSpeedLedgerRecords({ samples: mixed }, { localDeviceId: 'my-pc-01' });
  assert.equal(collected.length, 3, '仅允许 3 条可核实本机记录进入');
  assert.equal(collected._collectStats.excludedNonLocalCount, 6, '应准确排除 6 条非本机或无法核实来源记录');
  assert.equal(collected._collectStats.desktopCount, 2);
  assert.equal(collected._collectStats.cliCount, 1);

  const pool = speedCompareMod.filterAndBuildModelPool(collected, { dateRange: 'all', todayStr: '2026-12-05' });
  assert.equal(pool.meta.excludedNonLocalCount, 6);
  assert.equal(pool.meta.filteredDesktopCount, 2);
  assert.equal(pool.meta.filteredCliCount, 1);
});

test('11. 跨来源四级去重（samples + speedRecords + recentRequestLogs 同请求不重复计数且融合完整字段）', () => {
  const ts = Date.parse('2026-12-05T03:10:00Z');
  const sources = {
    samples: [
      { callId: 'req-001', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', timestamp: ts, inputTokens: 1000, outputTokens: 600, tps: 100, durationSec: 6.0 },
      { responseId: 'resp-002', source: 'desktop', cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', stepIndex: 4, model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', timestamp: ts + 60000, inputTokens: 1200, outputTokens: 800, ttftSec: 2.0 }
    ],
    speedRecords: [
      { callId: 'req-001', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', timestamp: ts, inputTokens: 1000, outputTokens: 600, ttftSec: 1.0, streamingSec: 5.0, streamingTps: 120 },
      { source: 'desktop', cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', stepIndex: 4, model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', timestamp: ts + 60000, inputTokens: 1200, outputTokens: 800, streamingSec: 4.0, streamingTps: 200, durationSec: 6.0, tps: 133.3 }
    ],
    recentRequestLogs: [
      // 无 callId 但内容指纹与 req-001 匹配（时间戳相差 1 秒）
      { source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', timestamp: ts + 1000, inputTokens: 1000, outputTokens: 600, tps: 100 }
    ]
  };

  const collected = speedCompareMod.collectSpeedLedgerRecords(sources);
  assert.equal(collected.length, 2, '三路输入中 5 条记录应精准去重为 2 条独立请求');
  assert.equal(collected._collectStats.dedupedCount, 3, '跨来源去重数应为 3');
  const r1 = collected.find((r) => r.rawCallId === 'req-001');
  assert.equal(r1.ttftSec, 1.0, '应融合 speedRecords 里的 ttftSec');
  assert.equal(r1.streamingTps, 120, '应融合 speedRecords 里的 streamingTps');
  assert.equal(r1.tps, 100, '应保留 samples 里的端到端 tps');
});

test('12. 缺失值按指标排除、保留实测 0 秒、整体与流式速率不互填、独立样本数准确重算', () => {
  const records = speedCompareMod.collectSpeedLedgerRecords([
    // 1. 实测 ttftSec = 0（合法零值），有 streamingTps 无 tps
    { callId: 'm1', source: 'desktop', model: 'Alpha 1 (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 0, streamingTps: 100 },
    // 2. 缺失 ttftSec（null），有 streamingTps 和 tps -> 严禁把 ttftSec 当 0，也不得用 durationSec*0.25 捏造
    { callId: 'm2', source: 'desktop', model: 'Alpha 1 (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, durationSec: 5.0, tps: 100, streamingTps: 140 },
    // 3. 仅有 tps 和 ttftSec，缺失 durationSec 与 streamingSec/streamingTps -> 流式口径下不得用 tps 回填
    { callId: 'm3', source: 'desktop', model: 'Alpha 1 (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 2.0, tps: 50 }
  ]);

  assert.equal(records[0].ttftSec, 0, '合法实测 0 秒必须保留为 0');
  assert.equal(records[1].ttftSec, null, '缺失 ttftSec 必须保持为 null，严禁捏造或当 0');
  assert.equal(records[2].streamingTps, null, '缺失 streamingTps 且无法推导 streamingSec 时严禁用端到端 tps 回填');

  const pool = speedCompareMod.filterAndBuildModelPool(records, { dateRange: 'all', todayStr: '2026-12-05' });
  const m = pool.models[0];
  const stStream = speedCompareMod.computeModelStats(m, 'streaming');
  const stE2e = speedCompareMod.computeModelStats(m, 'e2e');

  assert.equal(stStream.speedN, 2, '纯流式速率有效样本数应为 2（m1=100, m2=140）');
  assert.equal(stStream.tps.p50, 120, '纯流式速率 P50 应为 (100+140)/2 = 120');
  assert.equal(stStream.ttftN, 2, '首字延迟有效样本数应为 2（m1=0, m3=2.0，排除缺失的 m2）');
  assert.equal(stStream.ttft.p50, 1.0, '首字延迟 P50 应为 (0+2.0)/2 = 1.0s');
  assert.equal(stStream.pairedN, 1, '纯流式估算耗时仅用同时具备两项实测值的 m1（pairedN=1）');

  assert.equal(stE2e.speedN, 2, '端到端速率有效样本数应为 2（m2=100, m3=50，排除缺 tps 的 m1）');
  assert.equal(stE2e.tps.p50, 75, '端到端速率 P50 应为 (100+50)/2 = 75');
});

test('13. 全量时间预设（今天/近7天/上周/近14天/使用至今/自定义）与顶部共享状态双向联动', () => {
  // 2026-12-05 为周六 -> 本周一是 2026-11-30，上周完整自然周应为 2026-11-23（周一）至 2026-11-29（周日）
  const rToday = speedCompareMod.resolveDatePresetRange('today', '2026-12-05', '2026-10-20');
  assert.deepEqual(rToday, { preset: 'today', start: '2026-12-05', end: '2026-12-05' });

  const r7d = speedCompareMod.resolveDatePresetRange('7d', '2026-12-05', '2026-10-20');
  assert.deepEqual(r7d, { preset: '7d', start: '2026-11-29', end: '2026-12-05' });

  const rLastWeek = speedCompareMod.resolveDatePresetRange('lastWeek', '2026-12-05', '2026-10-20');
  assert.deepEqual(rLastWeek, { preset: 'lastWeek', start: '2026-11-23', end: '2026-11-29' });

  const r14d = speedCompareMod.resolveDatePresetRange('14d', '2026-12-05', '2026-10-20');
  assert.deepEqual(r14d, { preset: '14d', start: '2026-11-22', end: '2026-12-05' });

  const rAll = speedCompareMod.resolveDatePresetRange('all', '2026-12-05', '2026-10-20');
  assert.deepEqual(rAll, { preset: 'all', start: '2026-10-20', end: '2026-12-05' });

  // 周日边界测试：2026-12-06 为周日 -> 上周同样应为 2026-11-23 至 2026-11-29
  const rSunLastWeek = speedCompareMod.resolveDatePresetRange('lastWeek', '2026-12-06', '2026-10-20');
  assert.deepEqual(rSunLastWeek, { preset: 'lastWeek', start: '2026-11-23', end: '2026-11-29' });

  // 共享状态联动验证
  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const syncedChanges = [];
  const samples = [
    { callId: 'd-today', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 1.0, streamingTps: 150, tps: 110 },
    { callId: 'd-lastwk', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-11-25', outputTokens: 500, ttftSec: 1.5, streamingTps: 130, tps: 95 },
    { callId: 'd-old', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-10-22', outputTokens: 500, ttftSec: 2.0, streamingTps: 110, tps: 80 }
  ];
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: samples,
    filters: { dateRange: 'all', todayStr: '2026-12-05' },
    onDateFilterChange: (patch) => syncedChanges.push(patch)
  });

  assert.equal(cmp.getState().meta.validSpeedSamples, 3);
  host.querySelector('[data-spd-act="date-preset"][data-val="today"]').click();
  assert.equal(cmp.getState().meta.validSpeedSamples, 1);
  assert.equal(syncedChanges[syncedChanges.length - 1].dateRange, 'today');

  host.querySelector('[data-spd-act="date-preset"][data-val="lastWeek"]').click();
  assert.equal(cmp.getState().meta.validSpeedSamples, 1);
  assert.equal(cmp.getState().meta.effectiveStartDate, '2026-11-23');
  assert.equal(cmp.getState().meta.effectiveEndDate, '2026-11-29');

  // 无样本自定义区间验证
  cmp.setDateRange('custom', '2026-11-01', '2026-11-05');
  assert.equal(cmp.getState().meta.validSpeedSamples, 0);
  assert.equal(cmp.getState().selectedIds.length, 1, '改时间到无样本区间时必须保留原已选档位');
  assert.ok(host.textContent.includes('范围内无样本') || host.textContent.includes('无样本'));

  // 扩大范围回使用至今自动恢复
  cmp.setDateRange('all');
  assert.equal(cmp.getState().meta.validSpeedSamples, 3);
  assert.equal(cmp.getState().activeSelectedIds.length, 1, '扩大范围后原已选档位自动恢复数据');
  cmp.destroy();
});

test('14. 双柄日期滑条拖动与键盘操作、只读指标条巡检与横向拖拽防误触', () => {
  const dom = createRichMockDom({ width: 1200 });
  const { doc, win } = dom;
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const samples = [
    { callId: 's1', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-01', outputTokens: 500, ttftSec: 1.2, streamingTps: 140, tps: 100 },
    { callId: 's2', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-03', outputTokens: 500, ttftSec: 1.1, streamingTps: 150, tps: 110 },
    { callId: 's3', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 1.0, streamingTps: 160, tps: 120 }
  ];
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: samples,
    filters: { dateRange: 'all', todayStr: '2026-12-05' }
  });

  // 键盘右移起点手柄 2 天：2026-12-01 -> 2026-12-03
  let hStart = host.querySelector('[data-spd-date-handle="start"]');
  hStart.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  hStart = host.querySelector('[data-spd-date-handle="start"]');
  hStart.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(cmp.getState().meta.effectiveStartDate, '2026-12-03');
  assert.equal(cmp.getState().meta.validSpeedSamples, 2);

  // 鼠标拖动终点手柄往左（clientX 映射至中间位置）
  const hEnd = host.querySelector('[data-spd-date-handle="end"]');
  hEnd.dispatchEvent({ type: 'pointerdown', clientX: 1200, button: 0 });
  win.dispatchEvent({ type: 'pointermove', clientX: 600 });
  win.dispatchEvent({ type: 'pointerup', clientX: 600 });
  assert.equal(cmp.getState().meta.effectiveEndDate, '2026-12-03');
  assert.equal(cmp.getState().meta.validSpeedSamples, 1);

  // 只读指标条巡检（pointermove & focus）
  const bar = host.querySelector('[data-spd-readout-bar="true"]');
  assert.ok(bar, '首屏必须存在带巡检能力的只读指标条');
  bar.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 100 });
  assert.equal(bar.classList.contains('is-inspecting'), true);
  assert.ok(host.querySelector('[data-spd-tooltip]').classList.contains('is-open'));
  bar.dispatchEvent({ type: 'pointerleave' });
  assert.equal(bar.classList.contains('is-inspecting'), false);

  cmp.destroy();
  assert.equal(dom.getWinListenerCount(), 0);
});

test('15. 分档标识（低/中/高/超高/默认/档位未知）、真实变体保留与分组多选选择器连续勾选', () => {
  assert.equal(speedCompareMod.normalizeEffortKey('XHigh', ''), 'xhigh');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Gemini 4 Neon（超高）'), 'xhigh');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'gemini-4-hydrogen-tiered-high'), 'high');
  assert.equal(speedCompareMod.normalizeEffortKey('default', 'Model A'), 'default');
  assert.equal(speedCompareMod.normalizeEffortKey('', 'Legacy Model Without Tier'), 'unknown');

  const orchIdent = speedCompareMod.normalizeModelIdentity({ model: 'Gemini 4 Hydrogen (Orchestrator)' });
  assert.equal(orchIdent.variant, 'Orchestrator', '非档位括号变体 Orchestrator 必须保留');
  assert.equal(orchIdent.tierKey, 'unknown', '未指定档位时应标 unknown（档位未知）');

  const records = speedCompareMod.collectSpeedLedgerRecords([
    { callId: 't-low', source: 'desktop', model: 'Gemini 4 Neon (Low)', effort: 'Low', date: '2026-12-05', outputTokens: 500, ttftSec: 0.7, streamingTps: 190, tps: 150 },
    { callId: 't-med', source: 'desktop', model: 'Gemini 4 Neon (Medium)', effort: 'Medium', date: '2026-12-05', outputTokens: 500, ttftSec: 1.2, streamingTps: 165, tps: 120 },
    { callId: 't-high', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 2.4, streamingTps: 145, tps: 95 },
    { callId: 't-xhigh', source: 'desktop', model: 'Gemini 4 Neon (超高)', date: '2026-12-05', outputTokens: 500, ttftSec: 4.5, streamingTps: 130, tps: 75 },
    { callId: 't-def', source: 'desktop', model: 'Claude Opus 5.5', effort: 'default', date: '2026-12-05', outputTokens: 500, ttftSec: 1.8, streamingTps: 90, tps: 70 },
    { callId: 't-unk', source: 'desktop', model: 'Gemini 4 Argon Trial', date: '2026-12-05', outputTokens: 500, ttftSec: 1.1, streamingTps: 120, tps: 90 }
  ]);

  const { doc, win } = createRichMockDom();
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records,
    filters: { dateRange: 'all', todayStr: '2026-12-05' }
  });

  // 打开分组多选选择器
  cmp.openModelPicker();
  const picker = doc.body.querySelector('[data-spd-model-picker="true"]');
  assert.ok(picker, '必须弹出分组模型选择器');
  const neonGroup = picker.querySelector('[data-spd-picker-group="gemini-4-neon"]');
  assert.ok(neonGroup, 'Gemini 4 Neon 应合并为同一分组');
  assert.equal(neonGroup.querySelectorAll('[data-spd-picker-act="toggle-tier"]').length, 4, 'Gemini 4 Neon 组内应并排展示低/中/高/超高 4 个独立档位');
  assert.ok(picker.textContent.includes('超高') && picker.textContent.includes('默认') && picker.textContent.includes('档位未知'));

  // 一次展开连续取消并单独只选超高 + 跨模型混选（弹层不关闭）
  cmp.applyPreset('clear');
  cmp.openModelPicker();
  const p2 = doc.body.querySelector('[data-spd-model-picker="true"]');
  p2.querySelector('[data-spd-picker-act="toggle-tier"][data-id="gemini-4-neon::xhigh"]').click();
  assert.equal(cmp.hasOpenPopover(), true, '勾选一个档位后弹层应保持打开支持连续多选');
  assert.deepEqual(cmp.getState().selectedIds, ['gemini-4-neon::xhigh']);
  doc.body.querySelector('[data-spd-picker-act="toggle-tier"][data-id="claude-opus-5.5::default"]').click();
  assert.deepEqual(cmp.getState().selectedIds, ['gemini-4-neon::xhigh', 'claude-opus-5.5::default']);

  // 一键全选该组有样本全部档位
  doc.body.querySelector('[data-spd-picker-act="select-group-sampled"][data-group="gemini-4-neon"]').click();
  assert.equal(cmp.getState().selectedIds.filter((id) => id.startsWith('gemini-4-neon::')).length, 4);

  // Markdown 导出含完整「模型名 · 档位」
  const md = cmp.exportMarkdown();
  assert.ok(md.includes('Gemini 4 Neon · 超高') && md.includes('Claude Opus 5.5 · 默认'));
  cmp.destroy();
});

test('16. 插件标准下拉样式对齐（零原生 select、复用 ag-ph-select-trigger、启停卸载零残留）', () => {
  const dom = createRichMockDom({ width: 640 });
  const { doc, win } = dom;
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    theme: 'light',
    layoutMode: 'compact',
    records: buildMixedLedgerSamples(),
    filters: { dateRange: 'all', todayStr: '2026-12-05' }
  });

  // 逐视图扫描：横评全页零原生 <select>
  for (const vid of speedCompareMod.ALL_VIEW_IDS) {
    cmp.setView(vid);
    assert.equal(host.querySelectorAll('select').length, 0, `视角 ${vid} 不得残留原生 <select>`);
    const triggers = host.querySelectorAll('.ag-ph-select-trigger');
    assert.ok(triggers.length >= 1, `视角 ${vid} 必须复用插件标准 .ag-ph-select-trigger 控件`);
  }

  cmp.setView('leaderboard');
  // 点击首屏排序标准下拉触发器，验证弹层挂载、主题对齐与选中更新
  const heroSortTrig = host.querySelector('[data-spd-hero-sort="true"]');
  assert.ok(heroSortTrig);
  heroSortTrig.click();
  const menu = doc.body.querySelector('[data-spd-select-menu="true"]');
  assert.ok(menu, '点击标准下拉触发器应弹出对齐的浮层菜单');
  assert.equal(menu.getAttribute('data-theme'), 'light', '浮层菜单应同步浅色主题');
  menu.querySelector('[data-select-value="ttft"]').click();
  assert.equal(cmp.getState().heroSort, 'ttft');
  assert.equal(doc.body.querySelector('[data-spd-select-menu="true"]'), null, '选择后浮层应关闭');

  // 再次打开菜单后直接调用 dispose()，验证 E 启停卸载门禁幂等且零残留
  host.querySelector('[data-spd-hero-sort]').click();
  assert.ok(doc.body.querySelector('[data-spd-select-menu="true"]'));
  cmp.dispose();
  cmp.dispose(); // 幂等重复调用安全
  assert.equal(doc.body.querySelector('[data-spd-select-menu="true"]'), null, 'dispose 后浮层必须 100% 清理');
  assert.equal(dom.getWinListenerCount(), 0, 'dispose 后全局监听必须归零');
});

test('17. 真实 API callId 同步骤不误并、responseId 交叉去重、429 占位不污染 TTFT 及 missingCallBuckets 零差还原总请求数', () => {
  const ts = Date.parse('2026-12-01T04:00:00Z');
  const collected = speedCompareMod.collectSpeedLedgerRecords({
    speedRecords: [
      // 1) 同 cascadeId#stepIndex 下两条不同真实 API callId 的独立请求，绝不可误合并
      { callId: 'realApiCallAAA', source: 'desktop', cascadeId: '11111111-2222-3333-4444-555555555555', stepIndex: 10, model: 'Gemini 4 Hydrogen (High)', effort: 'High', date: '2026-12-01', timestamp: ts, inputTokens: 1000, outputTokens: 800, durationSec: 8.0, ttftSec: 4.0, streamingSec: 4.0, tps: 100, streamingTps: 200, status: 'final' },
      { callId: 'realApiCallBBB', source: 'desktop', cascadeId: '11111111-2222-3333-4444-555555555555', stepIndex: 10, model: 'Gemini 4 Hydrogen (High)', effort: 'High', date: '2026-12-01', timestamp: ts + 1000, inputTokens: 1000, outputTokens: 800, durationSec: 6.0, ttftSec: 2.0, streamingSec: 4.0, tps: 133.3, streamingTps: 300, status: 'final' },
      // 2) callId 与另一条的 responseId 交叉匹配 -> 应合并为同一条而非重复计数
      { callId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee#20', responseId: 'respCrossMatch999', source: 'desktop', cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', stepIndex: 20, model: 'Gemini 4 Hydrogen (High)', effort: 'High', date: '2026-12-01', timestamp: ts + 5000, inputTokens: 500, outputTokens: 400, durationSec: 5.0, ttftSec: 3.0, streamingSec: 2.0, tps: 80, streamingTps: 200, status: 'final' },
      { callId: 'respCrossMatch999', source: 'desktop', cascadeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', stepIndex: 20, model: 'Gemini 4 Hydrogen (High)', effort: 'High', date: '2026-12-01', timestamp: ts + 5000, inputTokens: 500, outputTokens: 400, durationSec: 5.0, ttftSec: 3.0, streamingSec: 2.0, tps: 80, streamingTps: 200, status: 'final' },
      // 3) 429 额度耗尽失败占位（isEstimated=true, outputTokens=0, ttftSec=0）-> 不污染 TTFT 样本，仍计入 totalCalls 与 missingSpeedCount
      { callId: '99999999-8888-7777-6666-555555555555#0', source: 'desktop', model: 'Gemini 4 Hydrogen (High)', effort: 'High', date: '2026-12-01', timestamp: ts + 9000, inputTokens: 0, outputTokens: 0, ttftSec: 0, isEstimated: true, status: 'final' }
    ],
    missingCallBuckets: [
      { date: '2026-12-01', source: 'desktop', accountScopeKey: 'unattributed', model: 'Gemini 4 Hydrogen (High)', effort: 'High', count: 5 },
      { date: '2026-11-01', source: 'desktop', accountScopeKey: 'unattributed', model: 'Gemini 4 Hydrogen (High)', effort: 'High', count: 7 }
    ]
  });

  const pool = speedCompareMod.filterAndBuildModelPool(collected, {
    dateRange: 'custom',
    customStart: '2026-11-28',
    customEnd: '2026-12-04',
    source: 'all',
    accountScope: 'all',
    todayStr: '2026-12-05'
  });
  assert.equal(pool.models.length, 1);
  const m = pool.models[0];
  const st = speedCompareMod.computeModelStats(m, 'streaming');
  assert.equal(m.totalCalls, 9, '3 条有效独立请求 + 1 条 429 占位 + 5 条窗口内缺速度桶 = 9');
  assert.equal(m.missingSpeedCount, 6, '1 条 429 占位 + 5 条窗口内缺速度桶 = 6');
  assert.equal(st.speedN, 3, '2 条不同真实 callId + 1 条交叉去重记录 = 3 个有效速度样本');
  assert.equal(st.ttftN, 3, '429 占位 ttftSec=0 不得进入有效 TTFT 样本');
  assert.equal(st.tps.p50, 200, '3 个流式样本 [200, 200, 300] 的中位数应为 200');
  assert.equal(st.ttft.p50, 3.0, '3 个 TTFT 样本 [2.0, 3.0, 4.0] 的中位数应为 3.0');
});

test('18. 单主卡片与日期滑块拖动节流松手重算', () => {
  const dom = createRichMockDom({ width: 1200 });
  const { doc, win } = dom;
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const samples = [
    { callId: 's1', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-01', outputTokens: 500, ttftSec: 1.2, streamingTps: 140, tps: 100 },
    { callId: 's2', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-03', outputTokens: 500, ttftSec: 1.1, streamingTps: 150, tps: 110 },
    { callId: 's3', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-05', outputTokens: 500, ttftSec: 1.0, streamingTps: 160, tps: 120 }
  ];
  let filterCommits = 0;
  const cmp = speedCompareMod.mount(host, {
    document: doc,
    window: win,
    lang: 'zh-CN',
    records: samples,
    filters: { dateRange: 'all', todayStr: '2026-12-05' },
    onDateFilterChange: () => { filterCommits += 1; }
  });

  const rootEl = host.querySelector('[data-ag-model-speed-compare="true"]');
  assert.equal(rootEl.querySelectorAll('[data-stage-view]').length,8);
  const layers = Array.from(rootEl.children);
  ['date-bar','dock','stage-card'].forEach((part,i)=>assert.equal(layers[i].getAttribute('data-spd-'+part),'true'));
  assert.equal(rootEl.querySelector('[data-spd-deep-shell]'), null);
  assert.ok(layers[2].querySelector('[data-spd-hero]'));

  // 2. 验证日期滑块拖动期间不触发松手级全量提交，且使用 transform 定位；松手后恰好提交一次完整重算
  const hEnd = host.querySelector('[data-spd-date-handle="end"]');
  const fillEl = host.querySelector('[data-spd-date-fill="true"]');
  assert.ok(String(fillEl.style.transform || '').includes('translate3d'), '日期填充条必须使用 GPU transform 定位');
  hEnd.dispatchEvent({ type: 'pointerdown', clientX: 1200, button: 0, pointerId: 1 });
  win.dispatchEvent({ type: 'pointermove', clientX: 900, pointerId: 1 });
  win.dispatchEvent({ type: 'pointermove', clientX: 600, pointerId: 1 });
  assert.equal(filterCommits, 0, '拖动过程中不得提前触发松手级全量提交');
  win.dispatchEvent({ type: 'pointerup', clientX: 600, pointerId: 1 });
  assert.equal(filterCommits, 1, '松手后必须执行恰好一次完整统计重算提交');
  assert.equal(cmp.getState().meta.effectiveEndDate, '2026-12-03');

  // 3. 验证 CSS 清理了默认鼠标焦点框并保留 :focus-visible
  const cssText = doc.getElementById('ag-model-speed-compare-styles')?.textContent || '';
  assert.ok(cssText.includes('-webkit-tap-highlight-color: transparent'));
  assert.ok(cssText.includes(':focus:not(:focus-visible)'));
  assert.ok(cssText.includes(':focus-visible'));

  cmp.destroy();
  assert.equal(dom.getWinListenerCount(), 0);
});

test('model-speed-compare: uses data-native-scrollbar 4px gutter + wheel scroll + native drag without AGHStripNav wrapping, preserving scrollLeft across view switches', () => {
  const prevGlobalHStrip = globalThis.AGHStripNav;
  try {
    const realHStripNav = require('../src/renderer/hstrip-nav');
    const dom = createRichMockDom({ width: 960 });
    const { doc, win } = dom;
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    win.AGHStripNav = realHStripNav;
    globalThis.AGHStripNav = realHStripNav;

    const samples = [
      { callId: 's1', source: 'desktop', model: 'Gemini 4 Neon (High)', effort: 'High', date: '2026-12-01', outputTokens: 500, ttftSec: 1.2, streamingTps: 140, tps: 100 },
      { callId: 's2', source: 'desktop', model: 'Gemini 4 Carbon (Medium)', effort: 'Medium', date: '2026-12-03', outputTokens: 500, ttftSec: 1.1, streamingTps: 150, tps: 110 }
    ];
    const cmp = speedCompareMod.mount(host, {
      document: doc,
      window: win,
      lang: 'zh-CN',
      records: samples,
      filters: { dateRange: 'all', todayStr: '2026-12-05' }
    });

    const chipsEl = host.querySelector('[data-spd-chips="true"]');
    const datePresetsEl = host.querySelector('[data-spd-date-presets="true"]');
    assert.ok(chipsEl && chipsEl.getAttribute('data-native-scrollbar') === 'true', '[data-spd-chips] must carry data-native-scrollbar="true"');
    assert.ok(datePresetsEl && datePresetsEl.getAttribute('data-native-scrollbar') === 'true', '[data-spd-date-presets] must carry data-native-scrollbar="true"');
    assert.equal(chipsEl.classList.contains('scrollbar-none'), false, '[data-spd-chips] must NOT hide scrollbar via scrollbar-none');
    assert.equal(datePresetsEl.classList.contains('scrollbar-none'), false, '[data-spd-date-presets] must NOT hide scrollbar via scrollbar-none');
    assert.equal(chipsEl.classList.contains('ag-hstrip-scroller'), false, '[data-spd-chips] must NOT be wrapped by AGHStripNav');
    assert.equal(datePresetsEl.classList.contains('ag-hstrip-scroller'), false, '[data-spd-date-presets] must NOT be wrapped by AGHStripNav');
    assert.equal(chipsEl.parentElement.classList.contains('ag-hstrip-box'), false, '[data-spd-chips] must NOT be wrapped in .ag-hstrip-box');
    assert.equal(datePresetsEl.parentElement.classList.contains('ag-hstrip-box'), false, '[data-spd-date-presets] must NOT be wrapped in .ag-hstrip-box');
    assert.ok(datePresetsEl.querySelector('.ag-spd-seg-indicator'), '[data-spd-date-presets] must retain .ag-spd-seg-indicator');
    assert.equal(cmp.getActiveDiagnostics().stripCleanupCount, 2, 'initial leaderboard mount tracks exactly 2 strips');

    // Verify original bindDragScrollStrip pointer drag works directly on chips strip
    chipsEl.scrollWidth = 1800;
    chipsEl.clientWidth = 800;
    chipsEl.scrollLeft = 20;
    chipsEl.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, clientX: 240 });
    win.dispatchEvent({ type: 'pointermove', clientX: 80 });
    win.dispatchEvent({ type: 'pointerup' });
    assert.equal(chipsEl.scrollLeft, 180, 'original bindDragScrollStrip pointer drag must pan scrollLeft by delta');

    // Verify non-Ctrl wheel scrolls horizontally and Ctrl+wheel does not hijack zoom
    let wheelPrevented = false;
    chipsEl.dispatchEvent({ type: 'wheel', deltaY: 60, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault() { wheelPrevented = true; }, stopPropagation() {} });
    assert.equal(wheelPrevented, true, 'non-Ctrl wheel on overflowing strip must scroll horizontally');
    assert.equal(chipsEl.scrollLeft, 240);
    let ctrlPrevented = false;
    chipsEl.dispatchEvent({ type: 'wheel', deltaY: 60, deltaX: 0, ctrlKey: true, metaKey: false, preventDefault() { ctrlPrevented = true; }, stopPropagation() {} });
    assert.equal(ctrlPrevented, false, 'Ctrl+wheel must not be hijacked');
    assert.equal(chipsEl.scrollLeft, 240);

    // Switching view to matrix must keep live strips intact and preserve scrollLeft
    const chipsParentBefore = chipsEl.parentElement;
    const dateParentBefore = datePresetsEl.parentElement;
    cmp.setView('matrix');

    assert.equal(host.querySelector('[data-spd-chips="true"]'), chipsEl, 'chips strip node must remain live across setView');
    assert.equal(chipsEl.parentElement, chipsParentBefore, 'live chips strip parent must stay untouched on setView');
    assert.equal(chipsEl.scrollLeft, 240, 'scrollLeft must be preserved across view switches');
    assert.equal(datePresetsEl.parentElement, dateParentBefore, 'live date preset strip parent must stay untouched on setView');

    // Arena matrix strip also carries data-native-scrollbar="true" and uses native drag without AGHStripNav wrapping
    const allStripsInMatrix = Array.from(host.querySelectorAll('[data-spd-hstrip]'));
    assert.equal(allStripsInMatrix.length, 3, 'matrix view should have date presets, chips, and matrix strips');
    for (const s of allStripsInMatrix) {
      assert.equal(s.getAttribute('data-native-scrollbar'), 'true', 'every [data-spd-hstrip] must carry data-native-scrollbar="true"');
      assert.equal(s.classList.contains('scrollbar-none'), false, 'no [data-spd-hstrip] should hide scrollbar via scrollbar-none');
      assert.equal(s.parentElement.classList.contains('ag-hstrip-box'), false, 'no [data-spd-hstrip] should be wrapped in .ag-hstrip-box');
    }
    assert.equal(cmp.getActiveDiagnostics().stripCleanupCount, 3, 'matrix view tracks exactly 3 strips');

    // Switching back and triggering dock re-renders must prune detached strips without unbounded accumulation
    cmp.setView('leaderboard');
    assert.equal(cmp.getActiveDiagnostics().stripCleanupCount, 2, 'leaving matrix view must prune detached matrix strip immediately');
    cmp.setRateMode('e2e');
    assert.equal(cmp.getActiveDiagnostics().stripCleanupCount, 2, 'dock re-render must prune replaced chips strip and stay bounded at 2');

    cmp.destroy();
    assert.equal(cmp.getActiveDiagnostics().stripCleanupCount, 0);
    assert.equal(dom.getWinListenerCount(), 0);
  } finally {
    if (prevGlobalHStrip === undefined) delete globalThis.AGHStripNav;
    else globalThis.AGHStripNav = prevGlobalHStrip;
  }
});
