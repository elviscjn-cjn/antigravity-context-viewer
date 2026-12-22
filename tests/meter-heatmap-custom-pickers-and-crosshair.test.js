'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const HEATMAP_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'heatmap.js');
const QUOTA_ACTIVITY_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'quota-activity.js');
const CHART_PALETTE_SRC_PATH = path.join(ROOT_DIR, 'src', 'renderer', 'chart-palette.js');
const { findBrowserExecutable, CdpClient } = require(path.join(__dirname, 'host-settings-browser-fixture.js'));

const TODAY = '2026-12-21';
const FIRST_USE = '2026-12-10';
const MAIN_POOL = 'shared_gemini_main';
const THIRD_POOL = 'shared_3p_pool';

const MOCK_I18N = {
  'zh-CN': {
    'quotaActivity.tokens': 'Token 总量',
    'quotaActivity.quota': '周额度 %',
    'quotaActivity.pool': '额度池',
    'quotaActivity.main': 'Gemini 主池',
    'quotaActivity.third': '3P 池',
    'quotaActivity.night': '凌晨',
    'quotaActivity.morning': '早上',
    'quotaActivity.afternoon': '下午',
    'quotaActivity.evening': '晚上',
    'quotaActivity.total': '合计',
    'quotaActivity.today': '今日',
    'quotaActivity.yesterday': '昨日',
    'quotaActivity.average': '近 7 日均值',
    'quotaActivity.compare': '同日对比',
    'quotaActivity.trend': '跨日趋势',
    'quotaActivity.addDate': '添加日期',
    'quotaActivity.remove': '移除',
    'quotaActivity.limit': '最多可同时显示 4 条线',
    'quotaActivity.select': '请选择要显示的曲线',
    'quotaActivity.empty': '此期间暂无快照。',
    'quotaActivity.missing': '无观测数据',
    'quotaActivity.estimated': '估算',
    'quotaActivity.reset': '跨重置',
    'datePicker.placeholder': '年 / 月 / 日',
    'datePicker.clear': '清除',
    'datePicker.today': '今天',
    'datePicker.prevMonth': '上个月',
    'datePicker.nextMonth': '下个月',
    'datePicker.weekdays': '日,一,二,三,四,五,六'
  },
  en: {
    'quotaActivity.tokens': 'Total tokens',
    'quotaActivity.quota': '7D quota %',
    'quotaActivity.pool': 'Quota pool',
    'quotaActivity.main': 'Gemini main pool',
    'quotaActivity.third': '3P pool',
    'quotaActivity.night': 'Night',
    'quotaActivity.morning': 'Morning',
    'quotaActivity.afternoon': 'Afternoon',
    'quotaActivity.evening': 'Evening',
    'quotaActivity.total': 'Total',
    'quotaActivity.today': 'Today',
    'quotaActivity.yesterday': 'Yesterday',
    'quotaActivity.average': '7-day average',
    'quotaActivity.compare': 'Compare days',
    'quotaActivity.trend': 'Slot trends',
    'quotaActivity.addDate': 'Add date',
    'quotaActivity.remove': 'Remove',
    'quotaActivity.limit': 'Show up to four lines',
    'quotaActivity.select': 'Select a series to display',
    'quotaActivity.empty': 'No snapshots for this period.',
    'quotaActivity.missing': 'No observations',
    'quotaActivity.estimated': 'Estimated',
    'quotaActivity.reset': 'Reset',
    'datePicker.placeholder': 'YYYY-MM-DD',
    'datePicker.clear': 'Clear',
    'datePicker.today': 'Today',
    'datePicker.prevMonth': 'Previous month',
    'datePicker.nextMonth': 'Next month',
    'datePicker.weekdays': 'Su,Mo,Tu,We,Th,Fr,Sa'
  }
};

function buildFixtureData() {
  const dailyMap = {};
  const mainDailyMap = {};
  const thirdDailyMap = {};
  const tokenSlots = {};
  const baseMs = Date.UTC(2026, 11, 10);
  for (let i = 0; i <= 11; i++) {
    const dt = new Date(baseMs + i * 86400000);
    const dk = dt.toISOString().slice(0, 10);
    const s0 = (i + 1) * 8000000;
    const s1 = (i + 1) * 4000000;
    const s2 = i === 11 ? 0 : (i + 2) * 6000000;
    const s3 = i === 11 ? 0 : (i + 3) * 9000000;
    dailyMap[dk] = { total: s0 + s1 + s2 + s3, input: s0, cache: s1 + s2, output: s3 };
    tokenSlots[dk] = [s0, s1, s2, s3];
    const pp = 5 + (i % 4) * 6;
    mainDailyMap[dk] = {
      totalPp: pp,
      slots: [0, 1, 2, 3].map(slotIdx => ({ slotIdx, samples: 2, pp: Number((pp * (slotIdx + 1) / 10).toFixed(2)) }))
    };
    thirdDailyMap[dk] = {
      totalPp: 2 + (i % 3) * 3,
      slots: [0, 1, 2, 3].map(slotIdx => ({ slotIdx, samples: 1, pp: Number(((2 + (i % 3) * 3) / 4).toFixed(2)) }))
    };
  }
  return {
    firstUseDate: FIRST_USE,
    todayStr: TODAY,
    dailyMap,
    quotaLedger: {
      accountScopeKey: 'acct_test_module_c',
      pools: [MAIN_POOL, THIRD_POOL],
      tokenStartDayYmd: FIRST_USE,
      tokenEndDayYmd: TODAY,
      tokenSlots,
      byPool: {
        [MAIN_POOL]: { dailyMap: mainDailyMap },
        [THIRD_POOL]: { dailyMap: thirdDailyMap }
      }
    }
  };
}

function mountMockHeatmap(data, opts = {}) {
  const docListeners = {};
  const winListeners = {};
  const store = new Map();
  class MockElement {
    constructor(tag) {
      this.tagName = String(tag || '').toLowerCase();
      this.attrs = {};
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.listeners = {};
      this.style = {
        _vars: {},
        setProperty(k, v) { this._vars[k] = String(v); this[k] = String(v); },
        getPropertyValue(k) { return this._vars[k] || ''; }
      };
      this.classList = {
        add: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.add(c));
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
          cs.forEach(c => s.delete(c));
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className || '').split(/\s+/).includes(c)
      };
      this.ownerDocument = doc;
    }
    getRootNode() { return doc; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return k in this.attrs ? this.attrs[k] : null;
    }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(n) {
      if (n.tagName === 'fragment') {
        for (const c of n.children) this.appendChild(c);
      } else {
        this.children.push(n);
        n.parentNode = this;
      }
      return n;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, extra = {}) {
      for (const fn of (this.listeners[k] || []).slice()) {
        fn({ target: this, stopPropagation() {}, preventDefault() {}, ...extra });
      }
    }
    click() { if (!this.disabled) this.fire('click'); }
    focus() { doc.activeElement = this; this.fire('focus'); }
    getBoundingClientRect() { return { width: 820, height: 235, left: 0, top: 0, right: 820, bottom: 235 }; }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
      if (selector === '*') return nodes;
      const tagMatch = selector.match(/^([a-zA-Z0-9_-]+)/);
      const tagName = tagMatch ? tagMatch[1].toLowerCase() : null;
      const attrs = Array.from(selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g));
      const classes = Array.from(selector.matchAll(/\.([\w-]+)/g)).map(m => m[1]);
      return nodes.filter(c => {
        if (!tagName && !attrs.length && !classes.length) return false;
        if (tagName && c.tagName !== tagName) return false;
        const okAttr = attrs.every(([, k, v]) => k in c.attrs && (v === undefined || c.attrs[k] === v));
        const okCls = classes.every(cls => c.classList.contains(cls));
        return okAttr && okCls;
      });
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  const doc = {
    createElement: tag => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    createTextNode: v => Object.assign(new MockElement('text'), { textContent: v }),
    createDocumentFragment: () => new MockElement('fragment'),
    head: null,
    activeElement: null,
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { docListeners[k] = (docListeners[k] || []).filter(f => f !== fn); },
    fireDoc(k, ev = {}) {
      for (const fn of (docListeners[k] || []).slice()) {
        fn({ stopPropagation() {}, preventDefault() {}, ...ev });
      }
    }
  };
  doc.head = new MockElement('head');
  const mount = new MockElement('main');
  const outsideNode = new MockElement('div');
  const winObj = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(k, fn) { (winListeners[k] ||= []).push(fn); },
    removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(f => f !== fn); },
    dispatchEvent(ev) { for (const fn of (winListeners[ev?.type] || []).slice()) fn(ev); return true; }
  };
  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026, 11, 21, 10, 0, 0])); }
    static now() { return new Date(2026, 11, 21, 10, 0, 0).getTime(); }
  }
  const context = vm.createContext({
    document: doc,
    window: winObj,
    console,
    setTimeout,
    clearTimeout,
    Date: MockDate,
    Intl,
    __AG_NORMALIZE_PANEL_LANG__: l => l,
    __AG_T_FOR_LANG__: (lang, key) => (MOCK_I18N[lang] && MOCK_I18N[lang][key]) || (MOCK_I18N.en && MOCK_I18N.en[key]) || key,
    localStorage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v) }
  });
  const paletteSrc = fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8');
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  vm.runInContext(paletteSrc, context, { filename: 'chart-palette.js' });
  vm.runInContext(hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID')), context, { filename: 'heatmap.js' });
  vm.runInContext(qaSrc, context, { filename: 'quota-activity.js' });

  const ctrl = context.window.renderProfileHeatmapInto(mount, data, {
    lang: opts.lang || 'zh-CN',
    todayStr: TODAY,
    firstUseDate: FIRST_USE,
    theme: opts.theme || 'dark',
    ...opts
  });
  return {
    ctrl,
    mount,
    doc,
    win: winObj,
    outsideNode,
    get: sel => mount.querySelector(sel),
    all: sel => mount.querySelectorAll(sel)
  };
}

test('1. 源码静态扫描：零原生 select/date、零紫色描边硬编码与零禁用词', () => {
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');

  // 严禁原生 select 与 input[type=date]
  assert.doesNotMatch(qaSrc, /node\(\s*[^,]+,\s*['"]select['"]/i, 'quota-activity.js 不得构造原生 <select>');
  assert.doesNotMatch(qaSrc, /createElement\(\s*['"]select['"]\s*\)/i, 'quota-activity.js 不得通过 createElement 构造原生 <select>');
  assert.doesNotMatch(qaSrc, /\.type\s*=\s*['"]date['"]/i, 'quota-activity.js 不得构造原生 <input type="date">');
  assert.doesNotMatch(hmSrc, /createElement\(\s*['"]select['"]\s*\)/i, 'heatmap.js 不得构造原生 <select>');
  assert.doesNotMatch(hmSrc, /\.type\s*=\s*['"]date['"]/i, 'heatmap.js 不得构造原生 <input type="date">');

  // 清除紫色描边与亮紫发光硬编码（仅允许热力图 5 档预设调色板数组定义）
  const forbiddenPurpleRe = /(?:#(?:e879f9|a855f7|8b5cf6|7c3aed|a78bfa|c084fc|9053f8|652ab7|4c1d95|9333ea|6b21a8|e9d5ff)\b|rgba?\(\s*(?:232\s*,\s*121\s*,\s*249|192\s*,\s*132\s*,\s*252|139\s*,\s*92\s*,\s*246|124\s*,\s*58\s*,\s*237|168\s*,\s*85\s*,\s*247|167\s*,\s*139\s*,\s*250))/i;
  const checkFilePurple = (fname, src) => {
    const lines = src.split(/\r?\n/);
    const hits = [];
    let inFallbackPurple = false;
    lines.forEach((line, idx) => {
      if (fname === 'heatmap.js' && /purple:\s*\{/.test(line)) inFallbackPurple = true;
      if (inFallbackPurple) {
        if (/\},?/.test(line)) inFallbackPurple = false;
        return;
      }
      if (forbiddenPurpleRe.test(line)) hits.push(`${fname}:${idx + 1}: ${line.trim()}`);
    });
    assert.deepEqual(hits, [], `${fname} 存在残留紫色描边/发光硬编码:\n${hits.join('\n')}`);
  };
  checkFilePurple('heatmap.js', hmSrc);
  checkFilePurple('quota-activity.js', qaSrc);

  // quota-activity 样式表内激活胶囊不得再借用宿主 accent（防紫色宿主污染）
  assert.doesNotMatch(qaSrc, /--om-hm-accent/, 'quota-activity.js 不得引用可能为紫色的 --om-hm-accent');

  // 严禁禁用词
  const forbiddenWordRe = new RegExp('(?:' + ['\u9a7e\u9a76\u8231', '\u5168\u666f\u9a7e\u9a76\u8231', 'cockpit', '\u5723\u8bde'].join('|') + ')', 'i');
  assert.doesNotMatch(hmSrc, forbiddenWordRe, 'heatmap.js 不得包含禁用词');
  assert.doesNotMatch(qaSrc, forbiddenWordRe, 'quota-activity.js 不得包含禁用词');
});

test('2. 定制周额度池下拉选择器：零原生 select、自定义浮层菜单、对勾标记、键盘与外部关闭', () => {
  const { ctrl, get, all, doc, outsideNode } = mountMockHeatmap(buildFixtureData(), { lang: 'zh-CN' });
  get('[data-om-metric="quota"]').click();

  assert.equal(all('select').length, 0, '周额度模式下不得渲染原生 <select>');
  const trigger = get('[data-om-quota-pool="true"]');
  assert.ok(trigger, '应渲染定制池下拉触发器');
  assert.equal(trigger.tagName, 'button');
  assert.equal(trigger.getAttribute('role'), 'combobox');
  assert.equal(trigger.getAttribute('aria-haspopup'), 'listbox');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(trigger.value, MAIN_POOL);

  const menu = get('[data-om-quota-pool-menu="true"]');
  assert.ok(menu);
  assert.equal(menu.hidden, true);

  // 点击展开定制菜单
  trigger.click();
  assert.equal(menu.hidden, false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  const opts = all('[data-om-quota-pool-option]');
  assert.equal(opts.length, 2);
  assert.equal(opts[0].getAttribute('aria-selected'), 'true');
  assert.ok(opts[0].textContent.includes('Gemini 主池') || opts[0].querySelector('.om-qa-pool-opt-text').textContent.includes('Gemini 主池'));
  assert.equal(opts[0].querySelector('.om-qa-pool-check').textContent, '✓');
  assert.equal(opts[1].getAttribute('aria-selected'), 'false');

  // Escape 关闭
  doc.fireDoc('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');

  // 再次展开并点击外部关闭
  trigger.click();
  assert.equal(menu.hidden, false);
  doc.fireDoc('pointerdown', { target: outsideNode });
  assert.equal(menu.hidden, true);

  // 展开并点击切换到 3P 池
  trigger.click();
  get('[data-om-quota-pool-option="' + THIRD_POOL + '"]').click();
  const afterTrigger = get('[data-om-quota-pool="true"]');
  assert.equal(afterTrigger.value, THIRD_POOL);
  assert.equal(afterTrigger.querySelector('.om-qa-pool-label').textContent, '3P 池');
  assert.equal(get('[data-om-quota-pool-menu="true"]').hidden, true);
  ctrl.destroy();
});

test('3. 定制主题日历浮层 Popover：零原生 date 输入、语言年月、禁用边界、对比圆点与清除/今天/联动添加', () => {
  const { ctrl, get, all, doc, outsideNode } = mountMockHeatmap(buildFixtureData(), { lang: 'zh-CN' });
  get('[data-om-v-subview="daily_slots_line"]').click();

  // 不得存在任何原生 <input type="date">
  const allInputs = all('input');
  assert.equal(allInputs.filter(n => n.type === 'date' || n.getAttribute('type') === 'date').length, 0, '不得渲染原生 <input type="date">');
  assert.equal(all('select').length, 0, '不得渲染原生 <select>');

  const dateTrigger = get('[data-qa-compare-date="true"]');
  assert.equal(dateTrigger.tagName, 'button');
  assert.equal(dateTrigger.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(dateTrigger.value, '2026-12-19');

  const popover = get('[data-qa-date-popover="true"]');
  assert.equal(popover.hidden, true);

  // 打开日历浮层
  dateTrigger.click();
  assert.equal(popover.hidden, false);
  assert.equal(dateTrigger.getAttribute('aria-expanded'), 'true');

  // 验证中文年月标题与 7 列星期头
  const titleZh = get('[data-qa-cal-title="true"]').textContent;
  assert.match(titleZh, /2026/, '日历标题应含年份');
  assert.match(titleZh, /12/, '中文日历标题应含 12 月');
  assert.equal(all('.om-qa-cal-weekday').length, 7);
  assert.equal(all('[data-qa-cal-day]').length, 42);

  // 验证禁用边界：早于首次使用日 2026-12-10 的 2026-12-09 禁用；晚于今天 2026-12-21 的 2026-12-22 禁用
  const beforeFirst = get('[data-qa-cal-day="2026-12-09"]');
  assert.equal(beforeFirst.disabled, true);
  assert.equal(beforeFirst.getAttribute('data-disabled-reason'), 'before-first');

  const futureDay = get('[data-qa-cal-day="2026-12-22"]');
  assert.equal(futureDay.disabled, true);
  assert.equal(futureDay.getAttribute('data-disabled-reason'), 'future');

  // 验证已加入对比线的日期（今日与昨日）带对比圆点标记
  const todayCell = get('[data-qa-cal-day="' + TODAY + '"]');
  assert.equal(todayCell.disabled, false);
  assert.equal(todayCell.getAttribute('data-compared'), 'true');
  assert.ok(todayCell.querySelector('.om-qa-cal-dot'));

  const selectedCell = get('[data-qa-cal-day="2026-12-19"]');
  assert.equal(selectedCell.getAttribute('data-selected'), 'true');

  // 点击清除按钮清空日期并关闭浮层
  get('[data-qa-cal-action="clear"]').click();
  assert.equal(popover.hidden, true);
  assert.equal(dateTrigger.value, '');
  assert.equal(get('[data-qa-add-date="true"]').disabled, true);

  // 点击今天按钮回到今天
  dateTrigger.click();
  get('[data-qa-cal-action="today"]').click();
  assert.equal(popover.hidden, true);
  assert.equal(dateTrigger.value, TODAY);

  // 打开日历点击历史日 2026-12-12 后关闭浮层并联动添加为第 4 条曲线
  dateTrigger.click();
  get('[data-qa-cal-day="2026-12-12"]').click();
  assert.equal(popover.hidden, true);
  assert.equal(dateTrigger.value, '2026-12-12');
  assert.equal(get('[data-qa-add-date="true"]').disabled, false);
  get('[data-qa-add-date="true"]').click();

  assert.equal(all('[data-qa-line]').length, 4, '应成功添加 2026-12-12 为第 4 条对比曲线');
  assert.ok(get('[data-qa-toggle="2026-12-12"]'));

  // 再次打开日历，2026-12-12 应带已对比圆点标记，点击外部关闭
  get('[data-qa-compare-date="true"]').click();
  assert.equal(get('[data-qa-cal-day="2026-12-12"]').getAttribute('data-compared'), 'true');
  doc.fireDoc('pointerdown', { target: outsideNode });
  assert.equal(get('[data-qa-date-popover="true"]').hidden, true);

  // 切换英文语言验证年月本地化
  ctrl.setLang('en');
  get('[data-qa-compare-date="true"]').click();
  assert.match(get('[data-qa-cal-title="true"]').textContent, /December.*2026|2026/i);
  doc.fireDoc('keydown', { key: 'Escape' });
  assert.equal(get('[data-qa-date-popover="true"]').hidden, true);
  ctrl.destroy();
});

test('4. 分时段折线交互重塑：竖向虚线准星、高亮微光环、悬浮详情小卡、边界翻转与平滑悬停追随', () => {
  const { ctrl, get, all } = mountMockHeatmap(buildFixtureData(), { lang: 'zh-CN' });
  get('[data-om-v-subview="daily_slots_line"]').click();

  const cross = get('[data-qa-crosshair="true"]');
  const tooltip = get('[data-qa-tooltip="true"]');
  assert.ok(cross, '应渲染竖向虚线准星');
  assert.ok(cross.getAttribute('stroke-dasharray'), '准星应为虚线');
  assert.ok(tooltip, '应渲染悬浮详情小卡');
  assert.equal(tooltip.classList.contains('is-visible'), false, '初始未悬停时不常驻遮挡曲线');

  // 悬停最左时段 00–06：小卡位于右侧
  const slot0 = get('[data-qa-inspect="0"]');
  slot0.fire('mouseenter');
  assert.equal(tooltip.classList.contains('is-visible'), true);
  assert.equal(cross.getAttribute('x1'), cross.getAttribute('x2'));
  assert.equal(tooltip.getAttribute('data-placement'), 'right');
  assert.equal(get('[data-qa-tip-title="true"]').textContent, '00–06');
  assert.equal(all('.om-qa-tip-dot').length, 3);
  assert.equal(all('[data-qa-reading]').length, 3);
  assert.ok(all('[data-qa-delta]').length >= 2, '对比曲线应展示相对差值');
  assert.ok(all('[data-qa-halo]').length >= 1, '激活时段圆点应渲染高亮微光环');

  // 悬停最右时段 18–24：小卡自动翻转至左侧避让边界
  const slot3 = get('[data-qa-inspect="3"]');
  slot3.fire('mouseenter');
  assert.equal(tooltip.getAttribute('data-placement'), 'left');
  assert.equal(get('[data-qa-tip-title="true"]').textContent, '18–24');

  // 点击 12–18 查看后不锁死悬停，鼠标移到其他时段立即追随
  const slot2 = get('[data-qa-inspect="2"]');
  slot2.click();
  assert.equal(tooltip.getAttribute('data-pinned'), 'false');
  assert.equal(get('[data-qa-pinned-badge="true"]').hidden, true);
  assert.equal(get('[data-qa-tip-title="true"]').textContent, '12–18');

  slot0.fire('mouseenter');
  assert.equal(get('[data-qa-tip-title="true"]').textContent, '00–06', '点击后移动鼠标必须立即追随新时段');

  // 鼠标离开图表自动隐藏悬浮小卡与准星
  get('[data-qa-chart-stage="true"]').fire('mouseleave');
  assert.equal(tooltip.classList.contains('is-visible'), false, '离开图表后小卡自动收起');
  assert.equal(cross.classList.contains('is-active'), false, '离开图表后准星自动隐藏');

  // 键盘导航与 Escape 收起保持可用
  slot2.fire('focus');
  assert.equal(tooltip.classList.contains('is-visible'), true);
  slot2.fire('keydown', { key: 'Escape' });
  assert.equal(tooltip.classList.contains('is-visible'), false, '按 Escape 应立即收起悬浮小卡');

  // 切到跨日趋势模式也具备悬浮小卡、合计与准星
  get('[data-qa-mode="trend"]').click();
  const trendTarget = get('[data-qa-inspect="6"]');
  trendTarget.fire('focus');
  assert.equal(all('[data-qa-reading]').length, 4);
  assert.ok(get('[data-qa-total="6"]'));
  ctrl.destroy();
});

test('5. 真实无头 Chromium 双主题验收：零白框、零紫边、248px 主题日历、定制池下拉与边界避让', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser.path) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }

  const paletteSrc = fs.readFileSync(CHART_PALETTE_SRC_PATH, 'utf8');
  const hmSrc = fs.readFileSync(HEATMAP_SRC_PATH, 'utf8');
  const hmRuntime = hmSrc.slice(hmSrc.indexOf('const OM_PROFILE_HM_STYLE_ID'));
  const qaSrc = fs.readFileSync(QUOTA_ACTIVITY_SRC_PATH, 'utf8');
  const fixtureData = buildFixtureData();

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-ag-page-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  :root {
    --ag-host-accent: #7748cf;
    --primary: #8b5cf6;
    --accent: #7748cf;
    --card: #16171b;
    --border: rgba(255, 255, 255, 0.12);
    --foreground: #ececef;
    --muted-foreground: #94a3b8;
  }
  html[data-ag-page-theme="light"] {
    --card: #ffffff;
    --border: rgba(17, 19, 28, 0.12);
    --foreground: #18181b;
    --muted-foreground: #64748b;
  }
  body { margin: 0; padding: 24px; background: #111215; color: var(--foreground); font-family: "Segoe UI", sans-serif; }
  html[data-ag-page-theme="light"] body { background: #f8fafc; }
  #mount { max-width: 900px; margin: 0 auto; padding: 16px; border-radius: 12px; background: var(--card); border: 1px solid var(--border); }
</style>
</head>
<body>
<div id="mount"></div>
<script>
  const __MOCK_I18N__ = ${JSON.stringify(MOCK_I18N)};
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = l => l;
  globalThis.__AG_T_FOR_LANG__ = (lang, key) => (__MOCK_I18N__[lang] && __MOCK_I18N__[lang][key]) || (__MOCK_I18N__.en && __MOCK_I18N__.en[key]) || key;
</script>
<script src="/chart-palette.js"></script>
<script src="/heatmap.js"></script>
<script src="/quota-activity.js"></script>
<script>
  const __DATA__ = ${JSON.stringify(fixtureData)};
  window.__mountWithTheme = (theme) => {
    document.documentElement.setAttribute('data-ag-page-theme', theme);
    if (window.__ctrl) { try { window.__ctrl.destroy(); } catch {} }
    window.__ctrl = window.renderProfileHeatmapInto(document.getElementById('mount'), __DATA__, {
      lang: 'zh-CN',
      todayStr: ${JSON.stringify(TODAY)},
      firstUseDate: ${JSON.stringify(FIRST_USE)},
      theme
    });
    return true;
  };
  window.__mountWithTheme('dark');
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/chart-palette.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(paletteSrc);
    } else if (req.url === '/heatmap.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(hmRuntime);
    } else if (req.url === '/quota-activity.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(qaSrc);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mod-c-chrome-'));
  const chrome = spawn(browser.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--window-size=1100,820',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for DevTools wsUrl')), 10000);
      const onData = chunk => {
        const m = String(chunk || '').match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chrome.stderr.on('data', onData);
      chrome.stdout.on('data', onData);
      chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited early: ${code}`)); });
    });

    const listResp = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const targets = await listResp.json();
    const pageTarget = targets.find(x => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // 等待页面挂载完毕
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evaluate('Boolean(document.querySelector("[data-om-profile-heatmap]"))');
      if (ready) break;
      await new Promise(r => setTimeout(r, 80));
    }

    const inspectTheme = async (theme) => cdp.evaluate(`(async () => {
      window.__mountWithTheme(${JSON.stringify(theme)});
      const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
      const isPurpleColor = (str) => {
        const m = String(str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/i);
        if (!m) return false;
        const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
        return b > g + 25 && r > g + 10;
      };

      // 1. 切到周额度 % 并打开定制池下拉
      document.querySelector('[data-om-metric="quota"]').click();
      const nativeSelectCountQuota = document.querySelectorAll('select').length;
      const poolBtn = document.querySelector('[data-om-quota-pool="true"]');
      const quotaActiveBorder = getComputedStyle(document.querySelector('[data-om-metric="quota"]')).borderColor;
      const quotaActiveBg = getComputedStyle(document.querySelector('[data-om-metric="quota"]')).backgroundColor;
      poolBtn.click();
      await waitMs(220);
      const poolMenu = document.querySelector('[data-om-quota-pool-menu="true"]');
      const poolMenuCs = getComputedStyle(poolMenu);
      const poolMenuBg = poolMenuCs.backgroundColor;
      const poolMenuRadius = poolMenuCs.borderRadius;
      const poolMenuBorder = poolMenuCs.borderColor;
      const poolMenuRect = poolMenu.getBoundingClientRect();
      const poolMenuVisible = poolMenuRect.width > 120 && poolMenuRect.height > 40;
      const arrowTransform = getComputedStyle(document.querySelector('.om-qa-pool-arrow')).transform;
      document.querySelector('[data-om-quota-pool-option="${THIRD_POOL}"]').click();
      const switchedPool = document.querySelector('[data-om-quota-pool="true"]').value;

      // 2. 切回 Token 总量 -> 分时段折线
      document.querySelector('[data-om-metric="tokens"]').click();
      document.querySelector('[data-om-v-subview="daily_slots_line"]').click();
      const nativeSelectCountLine = document.querySelectorAll('select').length;
      const nativeDateCountLine = document.querySelectorAll('input[type="date"]').length;

      // 检查所有激活态胶囊无紫色描边
      const activePills = [
        document.querySelector('[data-om-metric="tokens"]'),
        document.querySelector('.om-hm-range-btn.is-active'),
        document.querySelector('.om-v-subbar-btn.is-active'),
        document.querySelector('[data-qa-mode="compare"]'),
        document.querySelector('[data-qa-toggle="today"]')
      ].filter(Boolean);
      const pillStyles = activePills.map(el => {
        const cs = getComputedStyle(el);
        return {
          text: el.textContent.trim(),
          borderColor: cs.borderColor,
          backgroundColor: cs.backgroundColor,
          hasPurpleBorder: isPurpleColor(cs.borderColor),
          hasPurpleBg: isPurpleColor(cs.backgroundColor)
        };
      });

      // 打开定制日历浮层，检查宽度 248px 与选中胶囊色彩
      const dateBtn = document.querySelector('[data-qa-compare-date="true"]');
      dateBtn.click();
      await waitMs(200);
      const calPop = document.querySelector('[data-qa-date-popover="true"]');
      const calRect = calPop.getBoundingClientRect();
      const calCs = getComputedStyle(calPop);
      const calWidth = Math.round(calRect.width);
      const calBg = calCs.backgroundColor;
      const calRadius = calCs.borderRadius;
      const selDayBg = getComputedStyle(document.querySelector('[data-qa-cal-day][data-selected="true"]')).backgroundColor;
      const beforeFirstDisabled = document.querySelector('[data-qa-cal-day="2026-12-09"]').disabled;
      const futureDisabled = document.querySelector('[data-qa-cal-day="2026-12-22"]').disabled;
      document.querySelector('[data-qa-cal-day="2026-12-12"]').click();
      const calClosedAfterPick = calPop.hidden;
      const pickedVal = dateBtn.value;

      // 3. 悬停并点击 12-18 时段热区，检查零白框/蓝框、竖向虚线准星、悬浮小卡可见与不裁切
      const hit2 = document.querySelector('[data-qa-inspect="2"]');
      hit2.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      hit2.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await waitMs(160);
      const hit2Cs = getComputedStyle(hit2);
      const hitOutlineStyle = hit2Cs.outlineStyle;
      const hitOutlineWidth = hit2Cs.outlineWidth;
      const hitBoxShadow = hit2Cs.boxShadow;
      const hitFill = hit2Cs.fill;
      const hitStroke = hit2Cs.stroke;
      const svgOutlineStyle = getComputedStyle(document.querySelector('[data-qa-chart]')).outlineStyle;
      const crossEl = document.querySelector('[data-qa-crosshair="true"]');
      const crossCs = getComputedStyle(crossEl);
      const crossStrokeWidth = parseFloat(crossCs.strokeWidth);
      const crossDash = crossEl.getAttribute('stroke-dasharray');
      const crossStroke = crossCs.stroke;
      const tipEl = document.querySelector('[data-qa-tooltip="true"]');
      const stageRect = document.querySelector('[data-qa-chart-stage="true"]').getBoundingClientRect();
      const tipRect2 = tipEl.getBoundingClientRect();
      const tipVisible = tipEl.classList.contains('is-visible') && tipRect2.width > 160;
      const tipPinned = tipEl.getAttribute('data-pinned');
      const tip2InsideStage = tipRect2.left >= stageRect.left - 1 && tipRect2.right <= stageRect.right + 1;

      // 悬停最右时段 18-24 验证点击不锁死且自动左翻避让右边界
      const hit3 = document.querySelector('[data-qa-inspect="3"]');
      hit3.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      await waitMs(160);
      const tipPlacement3 = tipEl.getAttribute('data-placement');
      const tipTitle3 = document.querySelector('[data-qa-tip-title="true"]')?.textContent || '';
      const tipRect3 = tipEl.getBoundingClientRect();
      const tip3InsideStage = tipRect3.left >= stageRect.left - 1 && tipRect3.right <= stageRect.right + 1;

      return {
        theme: ${JSON.stringify(theme)},
        nativeSelectCountQuota,
        nativeSelectCountLine,
        nativeDateCountLine,
        quotaActiveBorder,
        quotaActiveBg,
        quotaActiveHasPurple: isPurpleColor(quotaActiveBorder) || isPurpleColor(quotaActiveBg),
        poolMenuBg,
        poolMenuRadius,
        poolMenuBorder,
        poolMenuVisible,
        arrowTransform,
        switchedPool,
        pillStyles,
        calWidth,
        calBg,
        calRadius,
        selDayBg,
        selDayHasPurple: isPurpleColor(selDayBg),
        beforeFirstDisabled,
        futureDisabled,
        calClosedAfterPick,
        pickedVal,
        hitOutlineStyle,
        hitOutlineWidth,
        hitBoxShadow,
        hitFill,
        hitStroke,
        svgOutlineStyle,
        crossStrokeWidth,
        crossDash,
        crossIsPurple: isPurpleColor(crossStroke),
        tipVisible,
        tipPinned,
        tip2InsideStage,
        tipPlacement3,
        tipTitle3,
        tip3InsideStage
      };
    })()`);

    const dark = await inspectTheme('dark');
    assert.equal(dark.nativeSelectCountQuota, 0);
    assert.equal(dark.nativeSelectCountLine, 0);
    assert.equal(dark.nativeDateCountLine, 0);
    assert.equal(dark.quotaActiveHasPurple, false, '深色周额度激活按钮不得发紫: ' + dark.quotaActiveBorder);
    assert.equal(dark.poolMenuBg, 'rgb(24, 25, 29)', '深色池浮层应为 #18191D');
    assert.equal(dark.poolMenuRadius, '10px');
    assert.equal(dark.poolMenuVisible, true);
    assert.notEqual(dark.arrowTransform, 'none', '展开箭头应有旋转动画');
    assert.equal(dark.switchedPool, THIRD_POOL);
    for (const p of dark.pillStyles) {
      assert.equal(p.hasPurpleBorder, false, `深色胶囊 ${p.text} 边框不得发紫: ${p.borderColor}`);
      assert.equal(p.hasPurpleBg, false, `深色胶囊 ${p.text} 背景不得发紫: ${p.backgroundColor}`);
      assert.equal(p.borderColor, 'rgba(255, 255, 255, 0.22)', `深色胶囊 ${p.text} 应使用中性高对比边框`);
      assert.equal(p.backgroundColor, 'rgba(255, 255, 255, 0.08)', `深色胶囊 ${p.text} 应使用中性微亮底`);
    }
    assert.equal(dark.calWidth, 248);
    assert.equal(dark.calBg, 'rgb(24, 25, 29)');
    assert.equal(dark.calRadius, '10px');
    assert.equal(dark.selDayHasPurple, false);
    assert.equal(dark.beforeFirstDisabled, true);
    assert.equal(dark.futureDisabled, true);
    assert.equal(dark.calClosedAfterPick, true);
    assert.equal(dark.pickedVal, '2026-12-12');
    assert.equal(dark.hitOutlineStyle, 'none', 'SVG 热区聚焦不得出现默认白色 outline 框');
    assert.equal(dark.hitOutlineWidth, '0px');
    assert.equal(dark.hitBoxShadow, 'none');
    assert.equal(dark.hitFill, 'rgba(0, 0, 0, 0)');
    assert.equal(dark.hitStroke, 'none');
    assert.equal(dark.svgOutlineStyle, 'none');
    assert.ok(dark.crossStrokeWidth >= 1 && dark.crossStrokeWidth <= 1.5);
    assert.ok(Boolean(dark.crossDash));
    assert.equal(dark.crossIsPurple, false);
    assert.equal(dark.tipVisible, true);
    assert.equal(dark.tipPinned, 'false');
    assert.equal(dark.tip2InsideStage, true);
    assert.equal(dark.tipPlacement3, 'left');
    assert.equal(dark.tipTitle3, '18–24');
    assert.equal(dark.tip3InsideStage, true);

    const light = await inspectTheme('light');
    assert.equal(light.nativeSelectCountQuota, 0);
    assert.equal(light.nativeDateCountLine, 0);
    assert.equal(light.quotaActiveHasPurple, false, '浅色周额度激活按钮不得发紫: ' + light.quotaActiveBorder);
    assert.equal(light.poolMenuBg, 'rgb(255, 255, 255)', '浅色池浮层应自适应浅白底');
    assert.equal(light.calBg, 'rgb(255, 255, 255)', '浅色日历浮层应自适应浅白底');
    assert.equal(light.calWidth, 248);
    for (const p of light.pillStyles) {
      assert.equal(p.hasPurpleBorder, false, `浅色胶囊 ${p.text} 边框不得发紫: ${p.borderColor}`);
      assert.equal(p.hasPurpleBg, false, `浅色胶囊 ${p.text} 背景不得发紫: ${p.backgroundColor}`);
      assert.equal(p.borderColor, 'rgba(17, 19, 28, 0.22)', `浅色胶囊 ${p.text} 应使用中性高对比边框`);
      assert.equal(p.backgroundColor, 'rgba(17, 19, 28, 0.06)', `浅色胶囊 ${p.text} 应使用中性微亮底`);
    }
    assert.equal(light.hitOutlineStyle, 'none');
    assert.equal(light.tipPlacement3, 'left');
    assert.equal(light.tip3InsideStage, true);
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch { }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
