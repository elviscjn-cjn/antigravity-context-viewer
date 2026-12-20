'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const { savePluginSettings, getPluginSettings } = require('../lib/meter-collector');
const redesign = require('../src/renderer/plan-page-redesign');

/**
 * 构建轻量但完整的富 DOM 模拟环境，支持 classList、attributes、innerHTML 解析、
 * querySelector/querySelectorAll、focus 追踪、requestAnimationFrame 与 prefers-reduced-motion。
 */
function createRichTestDom(options = {}) {
  const elementsById = new Map();
  let focusedEl = null;
  let rafSeq = 0;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  function parseHtmlInto(parent, html) {
    parent.children.length = 0;
    const raw = String(html || '');
    if (!raw.trim()) return;
    // 轻量级 HTML 结构解析器：支持嵌套标签、属性、文本与 SVG 保留
    const stack = [parent];
    const tokenRe = /<(\/)?([a-zA-Z0-9-]+)([^>]*?)(\/)?>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
      const cur = stack[stack.length - 1];
      if (m[5] !== undefined) {
        const txt = m[5];
        if (txt) {
          cur._textParts.push(txt);
        }
        continue;
      }
      const isClose = Boolean(m[1]);
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = Boolean(m[4]) || /^(input|br|hr|img|path|circle|rect|ellipse|polygon)$/i.test(tag);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = createEl(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : '';
        el.setAttribute(k, v);
      }
      cur.appendChild(el);
      if (!selfClose) stack.push(el);
    }
  }

  function matchesSelector(node, sel) {
    if (!node || !sel) return false;
    const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.some((p) => matchesSelector(node, p));
    if (sel.startsWith('#')) return node.id === sel.slice(1);
    if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
    const attrM = sel.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
    if (attrM) {
      const av = node.getAttribute(attrM[1]);
      return av !== null && (attrM[2] === undefined || av === attrM[2]);
    }
    if (/^[a-zA-Z0-9-]+$/.test(sel)) return node.tagName === sel.toUpperCase();
    return false;
  }

  function createEl(tagName = 'div', id = '') {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    let _className = '';
    let _rawInnerHtml = '';
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      parentNode: null,
      parentElement: null,
      children: [],
      _textParts: [],
      value: '',
      checked: false,
      disabled: false,
      title: '',
      tabIndex: 0,
      style: {
        display: '',
        opacity: '',
        left: '',
        top: '',
        width: '',
        transform: '',
        transition: '',
        filter: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        removeProperty(k) { styleProps.delete(k); delete this[k]; },
        getPropertyValue(k) { return styleProps.get(k) || this[k] || ''; }
      },
      get firstChild() { return node.children[0] || null; },
      get className() { return _className; },
      set className(val) {
        _className = String(val || '');
        classSet.clear();
        for (const c of _className.split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', _className);
      },
      classList: {
        add(...names) {
          for (const n of names) { if (n) classSet.add(n); }
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
        },
        toggle(n, force) {
          const on = typeof force === 'boolean' ? force : !classSet.has(n);
          if (on) classSet.add(n);
          else classSet.delete(n);
          _className = Array.from(classSet).join(' ');
          attrs.set('class', _className);
          return on;
        },
        contains(n) { return classSet.has(n); }
      },
      get textContent() {
        const own = node._textParts.join('');
        const sub = node.children.map((c) => c.textContent).join('');
        return own + sub;
      },
      set textContent(v) {
        node.children.length = 0;
        node._textParts = [String(v ?? '')];
        _rawInnerHtml = String(v ?? '');
      },
      get innerHTML() { return _rawInnerHtml; },
      set innerHTML(v) {
        _rawInnerHtml = String(v ?? '');
        node._textParts = [];
        parseHtmlInto(node, _rawInnerHtml);
      },
      setAttribute(k, v) {
        const sv = String(v);
        attrs.set(k, sv);
        if (k === 'id') {
          node.id = sv;
          if (sv) elementsById.set(sv, node);
        } else if (k === 'class') {
          node.className = sv;
        } else if (k === 'title') {
          node.title = sv;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = node;
        child.parentElement = node;
        const idx = node.children.indexOf(ref);
        if (idx >= 0) node.children.splice(idx, 0, child);
        else node.children.push(child);
        return child;
      },
      replaceChildren(...items) {
        for (const ch of node.children.slice()) ch.remove();
        node._textParts = [];
        for (const it of items) {
          if (typeof it === 'string') node._textParts.push(it);
          else if (it) node.appendChild(it);
        }
      },
      remove() {
        if (node.parentNode) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
          node.parentNode = null;
          node.parentElement = null;
        }
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (cur) => {
          for (const ch of cur.children) {
            if (matchesSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatch(type, ev = {}) {
        const eventObj = {
          type,
          target: node,
          currentTarget: node,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
          ...ev
        };
        let cur = node;
        while (cur) {
          const arr = cur._getListeners ? cur._getListeners(type) : [];
          for (const fn of arr.slice()) fn({ ...eventObj, currentTarget: cur });
          if (eventObj._stopped) break;
          cur = cur.parentNode;
        }
        return eventObj;
      },
      _getListeners(type) { return listeners.get(type) || []; },
      click() { return node.dispatch('click'); },
      focus() { focusedEl = node; },
      select() { },
      getRootNode() { return rootShadow; },
      getBoundingClientRect() {
        if (node._rect) return node._rect;
        const txtLen = String(node.textContent || '').length;
        return { left: 120, top: 140, right: 320, bottom: 176, width: Math.max(80, txtLen * 7.5 + 24), height: 36 };
      },
      get offsetWidth() { return 160; }
    };
    if (id) node.setAttribute('id', id);
    return node;
  }

  const head = createEl('head');
  const body = createEl('body');
  const rootShadow = createEl('div', 'mock-shadow-root');
  rootShadow.getElementById = (id) => elementsById.get(id) || null;

  // 预建套餐页 DOM 骨架
  for (const id of [
    'plan-summary-bar',
    'plan-summary-text',
    'plan-summary-tier-badge',
    'plan-summary-price-badge',
    'plan-summary-price-val',
    'plan-summary-price-cny',
    'plan-summary-price-delta',
    'plan-detail-card',
    'plan-detail-tier-badge',
    'p-det-account',
    'p-det-price',
    'p-det-price-tag',
    'direct-country-wrap',
    'direct-country-trigger',
    'direct-country-label',
    'direct-region-wrap',
    'direct-region-trigger',
    'direct-region-label',
    'direct-currency-wrap',
    'direct-currency-trigger',
    'direct-currency-label',
    'plan-cross-region-pill',
    'plan-indep-currency-pill',
    'plan-multiplier-bar',
    'plan-mult-label',
    'plan-mult-tier-badge',
    'plan-mult-val',
    'btn-plan-anim-slot',
    'btn-plan-anim-focus',
    'btn-plan-anim-count',
    'btn-plan-plat-warm18k',
    'btn-plan-plat-pt950',
    'btn-plan-plat-champagnePt',
    'btn-plan-gold-rose',
    'btn-plan-gold-champagne',
    'btn-plan-gold-neon',
    'chk-plan-price-delta'
  ]) {
    const n = createEl('div', id);
    rootShadow.appendChild(n);
  }
  elementsById.get('direct-country-wrap').appendChild(elementsById.get('direct-country-trigger'));
  elementsById.get('direct-country-trigger').appendChild(elementsById.get('direct-country-label'));
  elementsById.get('direct-region-wrap').appendChild(elementsById.get('direct-region-trigger'));
  elementsById.get('direct-region-trigger').appendChild(elementsById.get('direct-region-label'));
  elementsById.get('direct-currency-wrap').appendChild(elementsById.get('direct-currency-trigger'));
  elementsById.get('direct-currency-trigger').appendChild(elementsById.get('direct-currency-label'));

  const doc = {
    head,
    body,
    documentElement: body,
    createElement: (tag) => createEl(tag),
    getElementById: (id) => elementsById.get(id) || null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchDoc(type, ev = {}) {
      for (const fn of (docListeners.get(type) || []).slice()) fn({ type, ...ev });
    }
  };

  let reducedMotion = Boolean(options.reducedMotion);
  const win = {
    innerWidth: options.innerWidth || 1280,
    innerHeight: options.innerHeight || 800,
    getComputedStyle: () => ({
      fontFamily: 'Inter, sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      letterSpacing: '0px',
      paddingLeft: '9px',
      paddingRight: '9px',
      borderLeftWidth: '1.5px',
      borderRightWidth: '1.5px'
    }),
    matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reducedMotion : false }),
    requestAnimationFrame: (cb) => {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    setReducedMotion(val) { reducedMotion = Boolean(val); }
  };

  function flushRaf(nowTs = Date.now() + 1000) {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowTs);
  }

  return {
    doc,
    win,
    rootShadow,
    elementsById,
    getFocused: () => focusedEl,
    flushRaf
  };
}

// ============================================================================
// 1. 全球 105+ 国家/地区目录、7 大洲分组、纯内联 SVG 圆形国旗与搜索
// ============================================================================
test('1. 全球 105+ 国家/地区目录、纯内联 SVG 圆形国旗缓存与搜索过滤', () => {
  assert.ok(redesign.PLAN_REGION_CATALOG.length >= 101, `至少包含 AUTO + 100 国家/地区，当前 ${redesign.PLAN_REGION_CATALOG.length}`);
  assert.equal(redesign.PLAN_REGION_CATALOG[0].code, 'AUTO');
  assert.deepEqual(redesign.GROUP_ORDER, ['all', 'hot', 'asia', 'europe', 'americas', 'oceania', 'mea']);

  // 纯内联 SVG 圆形国旗，严禁系统 Emoji 国旗或外部图片 URL
  for (const code of ['AUTO', 'US', 'TW', 'TR', 'JP', 'KR', 'GB', 'DE', 'FR', 'BR', 'AU', 'NG', 'ZA', 'IS']) {
    const svg1 = redesign.renderRegionFlagSvg(code, 22);
    const svg2 = redesign.renderRegionFlagSvg(code, 22);
    assert.equal(svg1, svg2, `${code} SVG 应命中缓存且输出稳定`);
    assert.match(svg1, /^<svg\b[^>]*viewBox="0 0 24 24"/);
    assert.equal(/https?:\/\//i.test(svg1), false, `${code} SVG 严禁外部 CDN 链接`);
    assert.equal(/[\u{1F1E6}-\u{1F1FF}]/u.test(svg1), false, `${code} SVG 严禁系统 Emoji 国旗`);
  }

  // 校验不混入原型假数据（如 jpchen0319 或 $249.99）
  const modSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'plan-page-redesign.js'), 'utf8');
  assert.equal(/jpchen0319/i.test(modSrc), false, '不得包含原型个人假邮箱');
  assert.equal(/249\.99/.test(modSrc), false, '不得把原型假价格 $249.99 当真实价表');
});

// ============================================================================
// 2. 四档套餐材质映射、白金/彩金 3 预设、未定档 Ultra 待选态与 CSS 校验
// ============================================================================
test('2. 四档套餐切换材质映射（Free / Pro / Ultra 5x / Ultra 20x）与未定档 Ultra 待选态', () => {
  const dom = createRichTestDom();
  let statePlan = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'ultra', tierName: 'Google AI Ultra', email: 'u@example.com' },
    { priceMode: 'preset', subscriptionCountry: 'US 美国', subscriptionRegion: 'US 美国', region: 'US 美国' }
  );

  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.elementsById.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getPlanStatus: () => statePlan,
    onSelectTier: (tierId) => {
      statePlan = core.resolveEffectivePlanStatus(
        { status: 'identified', tierKey: 'ultra', tierName: 'Google AI Ultra', email: 'u@example.com' },
        {
          planTierOverride: tierId,
          priceMode: 'preset',
          subscriptionCountry: 'US 美国',
          subscriptionRegion: 'US 美国',
          region: 'US 美国'
        }
      );
    }
  });

  // 初始：自动识别 Ultra 但未知具体档位 -> 保留待选，不套 Pro $19.99
  const initialMeta = ctrl.syncPlanRedesignUi(statePlan);
  assert.equal(initialMeta.specKey, 'ultra');
  assert.equal(initialMeta.isUnsplitUltra, true);
  assert.equal(initialMeta.badgeLabel, 'ULTRA');
  assert.equal(dom.elementsById.get('plan-mult-val').textContent, '5x–20x 待选');
  assert.equal(statePlan.actualPricePaid, null);

  // 逐档切换验证：free -> pro -> ultra_5x -> ultra_20x
  const cases = [
    ['free', 'free', 'FREE', '0.2x'],
    ['pro', 'pro', 'PRO', '1x'],
    ['ultra_5x', 'ultra5', '5x ULTRA', '5x'],
    ['ultra_20x', 'ultra20', '20x ULTRA', '20x']
  ];
  for (const [tierId, expectedVisual, expectedBadge, expectedMult] of cases) {
    const meta = ctrl.setTier(tierId);
    assert.equal(meta.visualTier, expectedVisual);
    assert.equal(dom.elementsById.get('plan-summary-bar').getAttribute('data-tier'), expectedVisual);
    assert.equal(dom.elementsById.get('plan-detail-card').getAttribute('data-tier'), expectedVisual);
    assert.equal(dom.elementsById.get('plan-summary-price-badge').getAttribute('data-tier'), expectedVisual);
    assert.equal(dom.elementsById.get('plan-summary-tier-badge').textContent, expectedBadge);
    assert.equal(dom.elementsById.get('plan-detail-tier-badge').textContent, expectedBadge);
    assert.equal(dom.elementsById.get('plan-mult-tier-badge').textContent, expectedBadge);
    assert.equal(dom.elementsById.get('plan-mult-val').textContent, expectedMult);
  }

  // 切换白金预设与彩金预设
  ctrl.setPrefs({ platinumPreset: 'pt950', goldPreset: 'neon' }, { persist: false });
  assert.equal(dom.elementsById.get('plan-detail-card').getAttribute('data-platinum-preset'), 'pt950');
  assert.equal(dom.elementsById.get('plan-detail-card').getAttribute('data-gold-preset'), 'neon');

  // 检查样式包含 18K 暖白金 5 段拉丝渐变、118deg 斜向细纹、浅色白金字色与 20x 彩金双主题
  const css = redesign.buildPlanRedesignCss();
  assert.match(css, /linear-gradient\(125deg,\s*#fffdf7 0%,\s*#f3ede2 26%,\s*#ddd2be 50%,\s*#b6a892 76%,\s*#7c705f 100%\)/i);
  assert.match(css, /repeating-linear-gradient\(118deg/);
  assert.match(css, /#be3e6c 0%,\s*#c67b2e 34%,\s*#7c3aed 68%,\s*#0f8678 100%/i);
  assert.equal(css.includes('💎'), false, '样式中不得包含钻石图标');

  ctrl.destroy();
});

// ============================================================================
// 3. 右上角价格胶囊三种 60fps 动效（slot / focus / count）与 reduced-motion 静默直切
// ============================================================================
test('3. 价格胶囊三种动效（slot / focus / count）、差价浮标与 prefers-reduced-motion', () => {
  const dom = createRichTestDom();
  const animator = redesign.createPriceCapsuleAnimator({ win: dom.win, doc: dom.doc });
  const badgeEl = dom.elementsById.get('plan-summary-price-badge');
  const priceValEl = dom.elementsById.get('plan-summary-price-val');
  const priceCnyEl = dom.elementsById.get('plan-summary-price-cny');
  const deltaEl = dom.elementsById.get('plan-summary-price-delta');

  // 首次初始化直出
  const r0 = animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 19.99, cycle: '/月', cnyText: '· ≈ ¥134.3 CNY', cnyNum: 134.3,
    prefs: { priceAnim: 'slot', priceMs: 460, showDelta: true },
    lang: 'zh-CN'
  });
  assert.equal(r0.mode, 'direct');
  assert.equal(priceValEl.textContent, '$19.99/月');

  // 1) slot 滚轮老虎机（涨价 -> is-rise + +¥ 差价浮标 + slot-reel）
  const r1 = animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 99.99, cycle: '/月', cnyText: '· ≈ ¥671.9 CNY', cnyNum: 671.9,
    prefs: { priceAnim: 'slot', priceMs: 460, showDelta: true },
    lang: 'zh-CN'
  });
  assert.equal(r1.mode, 'slot');
  assert.equal(r1.dir, 'rise');
  assert.ok(badgeEl.classList.contains('is-rise'));
  assert.ok(badgeEl.classList.contains('is-sweeping'));
  assert.ok(priceValEl.querySelector('.ag-pt-slot-wrap'), 'slot 模式必须渲染滚轮老虎机容器');
  assert.ok(priceValEl.querySelectorAll('.ag-pt-slot-reel').length >= 4, 'slot 模式必须逐位生成数字滚轮');
  assert.match(deltaEl.textContent, /^\+¥/);
  assert.ok(deltaEl.classList.contains('is-active'));

  // 2) focus 对焦虚化（跌价 -> is-drop + -¥ 差价浮标 + focus-stage）
  const r2 = animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '¥', num: 2900, cycle: '/月', cnyText: '· ≈ ¥123.3 CNY', cnyNum: 123.3,
    prefs: { priceAnim: 'focus', priceMs: 460, showDelta: true },
    lang: 'zh-CN'
  });
  assert.equal(r2.mode, 'focus');
  assert.equal(r2.dir, 'drop');
  assert.ok(badgeEl.classList.contains('is-drop'));
  assert.ok(priceValEl.querySelector('.ag-pt-focus-stage'), 'focus 模式必须渲染对焦虚化舞台');
  assert.match(deltaEl.textContent, /^-¥/);

  // 3) count 数字计数（rAF 三次缓出插值，Free 0 元平滑无 NaN）
  const r3 = animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '¥', num: 0, cycle: '/月', cnyText: '· 免费', cnyNum: 0,
    prefs: { priceAnim: 'count', priceMs: 200, showDelta: true },
    lang: 'zh-CN'
  });
  assert.equal(r3.mode, 'count');
  dom.flushRaf(Date.now() + 5000);
  assert.equal(priceValEl.textContent, '¥0/月');
  assert.equal(priceValEl.textContent.includes('NaN'), false, 'Free 0 元态严禁出现 NaN');

  // 4) prefers-reduced-motion: reduce -> 静默直切，无动画类
  dom.win.setReducedMotion(true);
  const r4 = animator.apply({
    badgeEl, priceValEl, priceCnyEl, deltaEl,
    symbol: '$', num: 199.99, cycle: '/月', cnyText: '· ≈ ¥1343.9 CNY', cnyNum: 1343.9,
    prefs: { priceAnim: 'slot', priceMs: 460, showDelta: true },
    lang: 'zh-CN'
  });
  assert.equal(r4.mode, 'reduced-motion');
  assert.equal(r4.animated, false);
  assert.equal(priceValEl.textContent, '$199.99/月');
  assert.equal(badgeEl.classList.contains('is-sweeping'), false);

  animator.reset();
});

// ============================================================================
// 4. 三个 3D 滚轮交互（鼠标、键盘、确认、取消、焦点返回、防裁切、跨区解耦与互斥）
// ============================================================================
test('4. 三个 3D 滚轮：键盘导航、确认/取消、焦点返回、视口防裁切、跨区解耦与下拉互斥', () => {
  const dom = createRichTestDom({ innerWidth: 420, innerHeight: 500 });
  const events = { account: null, country: null, currency: null, closedDropdowns: 0 };
  let statePlan = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'cross@example.com' },
    {
      accountRegion: 'TW 中国台湾',
      country: 'TW 中国台湾',
      subscriptionCountry: 'TR 土耳其',
      subscriptionRegion: 'TR 土耳其',
      region: 'TR 土耳其',
      subscriptionCurrency: 'TRY',
      currency: 'TRY',
      priceMode: 'preset'
    }
  );

  // 把触发器放到靠右下角，验证视口边缘防裁切夹紧
  const countryTrig = dom.elementsById.get('direct-region-trigger');
  countryTrig._rect = { left: 360, top: 440, right: 410, bottom: 476, width: 50, height: 36 };
  const accTrig = dom.elementsById.get('direct-country-trigger');

  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.elementsById.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getPlanStatus: () => statePlan,
    closePlanDropdowns: () => { events.closedDropdowns += 1; },
    onSelectAccountRegion: (val) => { events.account = val; },
    onSelectBillingCountry: (item) => { events.country = item.code; },
    onSelectBillingCurrency: (curCode) => { events.currency = curCode; }
  });

  // 初始跨区徽标校验（TW 账号 + TR 订阅国家 -> 显示跨区独立徽标）
  ctrl.syncPlanRedesignUi(statePlan);
  assert.equal(dom.elementsById.get('plan-cross-region-pill').classList.contains('is-hidden'), false);
  assert.match(dom.elementsById.get('plan-cross-region-pill').textContent, /跨区独立/);
  assert.equal(dom.elementsById.get('plan-indep-currency-pill').classList.contains('is-hidden'), true);

  // 打开「账号所在地区」滚轮：搜索 JP -> ArrowDown/Enter 确认 -> 焦点返回 accTrig
  const accWheel = ctrl.openWheel('account', accTrig);
  assert.ok(accWheel);
  assert.ok(events.closedDropdowns >= 1, '打开滚轮时必须关闭互斥套餐下拉');
  assert.match(accWheel.pillEl.textContent, /账号归属独立/);

  // 键盘 Escape 取消，焦点必须返回原触发器
  accWheel.vpEl.dispatch('keydown', { key: 'Escape' });
  assert.equal(ctrl.getActiveWheel(), null);
  assert.equal(dom.getFocused(), accTrig, '按 Escape 取消后焦点必须返回账号地区触发器');

  // 再次打开账号地区滚轮，搜索 JP 并按 Enter 确认
  const accWheel2 = ctrl.openWheel('account', accTrig);
  accWheel2.qEl.value = 'JP';
  accWheel2.qEl.dispatch('input', { target: { value: 'JP' } });
  assert.equal(accWheel2.items.length, 1);
  assert.equal(accWheel2.items[0].code, 'JP');
  accWheel2.vpEl.dispatch('keydown', { key: 'Enter' });
  assert.equal(events.account, 'JP 日本');
  assert.equal(dom.getFocused(), accTrig, '按 Enter 确认后焦点必须返回原触发器');

  // 打开「订阅国家」滚轮，校验视口边缘防裁切夹紧 + 滚轮物理与键盘 ArrowDown
  const subWheel = ctrl.openWheel('country', countryTrig);
  assert.ok(subWheel);
  const overlayEl = dom.rootShadow.querySelector('[data-plan-wheel-overlay="country"]');
  assert.ok(overlayEl);
  const leftNum = parseInt(overlayEl.style.left, 10);
  const topNum = parseInt(overlayEl.style.top, 10);
  assert.ok(leftNum >= 12 && leftNum <= 420 - 376, `浮层左坐标必须防裁切夹紧，实际 ${leftNum}`);
  assert.ok(topNum >= 12 && topNum <= 500 - 446, `浮层顶坐标必须防裁切夹紧，实际 ${topNum}`);

  const beforeIdx = Math.round(subWheel.pos);
  subWheel.vpEl.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(Math.round(subWheel.pos), beforeIdx + 1, 'ArrowDown 应下移一项');
  subWheel.vpEl.dispatch('keydown', { key: 'ArrowUp' });
  assert.equal(Math.round(subWheel.pos), beforeIdx, 'ArrowUp 应上移一项');
  // 鼠标滚轮驱动速度与箭头倾角
  subWheel.vpEl.dispatch('wheel', { deltaY: 120 });
  assert.ok(subWheel.vel > 0, '鼠标滚轮应产生滚动初速度');
  subWheel.renderFrame();
  assert.ok(subWheel.pillEl.classList.contains('is-scrolling'), '滚动期间底部预览胶囊应进入虚化态');

  // 点取消按钮，焦点返回订阅国家触发器
  subWheel.cancelEl.click();
  assert.equal(ctrl.getActiveWheel(), null);
  assert.equal(dom.getFocused(), countryTrig, '点取消按钮后焦点必须返回原触发器');

  // 打开「订阅币种」滚轮：不含 AUTO 且去重币种，搜索 USD 并确认
  const curTrig = dom.elementsById.get('direct-currency-trigger');
  const curWheel = ctrl.openWheel('currency', curTrig);
  assert.equal(curWheel.items.some((x) => x.code === 'AUTO'), false, '订阅币种滚轮不得包含 AUTO');
  curWheel.qEl.value = 'USD';
  curWheel.qEl.dispatch('input', { target: { value: 'USD' } });
  assert.equal(curWheel.items[0].curCode, 'USD');
  curWheel.okEl.click();
  assert.equal(events.currency, 'USD');
  assert.equal(dom.getFocused(), curTrig, '点确认按钮后焦点必须返回原触发器');

  ctrl.destroy();
});

// ============================================================================
// 5. 原 TXT 四个边界 Bug 闭环专项测试
// ============================================================================
test('5. 原 TXT 四个边界闭环：独立币种切套餐换算 / 行内编辑清理 / 打开滚轮同步刷新 / Free 0 元态', () => {
  // --- 边界 1：独立币种切套餐金额不错乱 ---
  // 土耳其订阅国家 (TR, 主币种 TRY) + 独立币种 USD，切换 Pro -> Ultra 5x -> Ultra 20x
  const trProUsd = redesign.calcPlanPriceForCountryAndCurrency(core, 'TR 土耳其', 'USD', 'pro');
  const trU5Usd = redesign.calcPlanPriceForCountryAndCurrency(core, 'TR 土耳其', 'USD', 'ultra_5x');
  const trU20Usd = redesign.calcPlanPriceForCountryAndCurrency(core, 'TR 土耳其', 'USD', 'ultra_20x');

  // 验证真实二维矩阵 TR: pro=869.99 TRY, ultra_5x=4749.99 TRY, ultra_20x=8999.99 TRY
  // 按 meter-core 真实汇率换算成 USD，绝不能把 4749.99 或 8999.99 硬塞成 $4749.99！
  assert.equal(trProUsd.isIndependentCurrency, true);
  assert.equal(trProUsd.currency, 'USD');
  assert.ok(trProUsd.amount > 10 && trProUsd.amount < 30, `TR Pro 换算 USD 应约 $17.22，实际 ${trProUsd.amount}`);
  assert.ok(trU5Usd.amount > 80 && trU5Usd.amount < 120, `TR Ultra 5x 换算 USD 应约 $94.01，实际 ${trU5Usd.amount}`);
  assert.ok(trU20Usd.amount > 150 && trU20Usd.amount < 210, `TR Ultra 20x 换算 USD 应约 $178.12，实际 ${trU20Usd.amount}`);
  assert.notEqual(trU5Usd.amount, 4749.99, '严禁把 TRY 原数值硬塞进 USD');

  // --- 边界 2：内联编辑态中途切套餐安全清理残留 input ---
  const dom = createRichTestDom();
  let statePlan = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'edge@example.com' },
    {
      subscriptionCountry: 'JP 日本',
      subscriptionRegion: 'JP 日本',
      region: 'JP 日本',
      subscriptionCurrency: 'JPY',
      currency: 'JPY',
      priceMode: 'custom',
      actualPricePaid: 2500
    }
  );
  let savedInlineVal = null;
  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.elementsById.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getPlanStatus: () => statePlan,
    onSaveInlineCustomAmount: (v) => { savedInlineVal = v; },
    onSelectTier: (tierId) => {
      statePlan = core.resolveEffectivePlanStatus(
        { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'edge@example.com' },
        {
          planTierOverride: tierId,
          subscriptionCountry: 'JP 日本',
          subscriptionRegion: 'JP 日本',
          region: 'JP 日本',
          priceMode: 'preset'
        }
      );
    }
  });
  ctrl.syncPlanRedesignUi(statePlan);
  assert.equal(dom.elementsById.get('p-det-price').classList.contains('is-editable'), true);

  // 进入行内编辑态
  assert.equal(ctrl.beginInlinePriceEdit(), true);
  assert.equal(ctrl.isInlineEditing(), true);
  assert.ok(dom.elementsById.get('p-det-price').querySelector('input'), '应出现行内编辑 input');

  // 处于编辑态时直接切换套餐 -> 必须强制清理残留 input
  ctrl.setTier('ultra_5x');
  assert.equal(ctrl.isInlineEditing(), false);
  assert.equal(dom.elementsById.get('p-det-price').querySelector('input'), null, '切套餐后必须清理残留行内编辑 input');

  // --- 边界 3：3D 滚轮打开态切套餐，底部悬浮预览胶囊立即按新套餐重算刷新 ---
  const wheel = ctrl.openWheel('country', dom.elementsById.get('direct-region-trigger'));
  assert.ok(wheel);
  // 当前为 JP + ultra_5x -> ¥14,500/月
  assert.match(wheel.pillEl.textContent, /14,500/);
  // 在滚轮保持打开的情况下切换套餐为 ultra_20x -> 立即刷新为 ¥32,000/月
  ctrl.setTier('ultra_20x');
  assert.ok(ctrl.getActiveWheel(), '切套餐不应破坏或漏刷已打开滚轮胶囊');
  assert.match(wheel.pillEl.textContent, /32,000/, '滚轮打开态切套餐必须立即刷新底部胶囊价格');

  // --- 边界 4：Free 档 0 元态平滑展示不 NaN ---
  ctrl.setTier('free');
  assert.match(wheel.pillEl.textContent, /¥0\/月/);
  assert.match(wheel.pillEl.textContent, /免费基础档/);
  assert.equal(wheel.pillEl.textContent.includes('NaN'), false);

  const freeCalc = redesign.calcPlanPriceForCountryAndCurrency(core, 'JP 日本', 'JPY', 'free');
  assert.equal(freeCalc.isFree, true);
  assert.equal(freeCalc.amount, 0);
  assert.equal(freeCalc.cnyAmount, 0);

  ctrl.destroy();
});

// ============================================================================
// 6. zh-CN / zh-TW / en 三语文案完整性与零中英文括号校验
// ============================================================================
test('6. zh-CN / zh-TW / en 三语文案完整且零中英文括号，英文无残留汉字', () => {
  const langs = ['zh-CN', 'zh-TW', 'en'];
  const baseKeys = Object.keys(redesign.PLAN_REDESIGN_I18N['zh-CN']).sort();

  const walkStrings = (obj, prefix = '') => {
    const pairs = [];
    for (const [k, v] of Object.entries(obj)) {
      const fk = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') pairs.push([fk, v]);
      else if (v && typeof v === 'object') pairs.push(...walkStrings(v, fk));
    }
    return pairs;
  };

  for (const lang of langs) {
    const dict = redesign.PLAN_REDESIGN_I18N[lang];
    assert.deepEqual(Object.keys(dict).sort(), baseKeys, `${lang} 顶层键必须与 zh-CN 完全一致`);
    for (const [k, v] of walkStrings(dict)) {
      assert.ok(v.trim().length > 0, `${lang}.${k} 不可为空`);
      assert.equal(/[()（）]/.test(v), false, `${lang}.${k} 不得包含中英文括号: ${v}`);
      if (lang === 'en') {
        assert.equal(/[\u4e00-\u9fff]/.test(v), false, `en.${k} 不得残留汉字: ${v}`);
      }
    }
  }
});

// ============================================================================
// 7. 跨区/独立币种持久化保存与重启恢复校验（独立临时目录隔离）
// ============================================================================
test('7. 跨区与独立币种保存及刷新/重启恢复一致性（独立临时 agDir）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-plan-redesign-persist-'));
  try {
    const email = 'cross_region_test@example.invalid';
    const saveRes = savePluginSettings({
      email,
      customPlan: {
        planTierOverride: 'ultra_5x',
        accountRegion: 'TW 中国台湾',
        country: 'TW 中国台湾',
        subscriptionCountry: 'TR 土耳其',
        subscriptionRegion: 'TR 土耳其',
        region: 'TR 土耳其',
        subscriptionCurrency: 'USD',
        currency: 'USD',
        currencySource: 'custom',
        priceMode: 'preset',
        priceAnim: 'focus',
        platinumPreset: 'pt950',
        goldPreset: 'champagne',
        showDelta: false
      }
    }, { agDir: tmpDir });
    assert.equal(saveRes.ok, true);

    const loaded = getPluginSettings({ agDir: tmpDir, email });
    assert.equal(loaded.ok, true);
    assert.equal(loaded.customPlan.accountRegion, 'TW 中国台湾');
    assert.equal(loaded.customPlan.subscriptionCountry, 'TR 土耳其');
    assert.equal(loaded.customPlan.subscriptionCurrency, 'USD');
    assert.equal(loaded.customPlan.planTierOverride, 'ultra_5x');

    // 重新解析生效套餐状态（模拟刷新恢复）
    const restored = core.resolveEffectivePlanStatus(
      { status: 'identified', tierKey: 'ultra', tierName: 'Google AI Ultra', email },
      loaded.customPlan,
      { currentEmail: email }
    );
    assert.equal(restored.accountRegion, 'TW 中国台湾');
    assert.equal(restored.subscriptionCountry, 'TR 土耳其');
    assert.equal(restored.subscriptionCurrency, 'USD');
    assert.equal(restored.tierSpecKey, 'ultra_5x');
    assert.equal(redesign.isCrossRegionState(restored.accountRegion, restored.subscriptionCountry), true);
    assert.equal(redesign.isIndependentCurrencyState(restored.subscriptionCountry, restored.subscriptionCurrency, core), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 8. 指针拖拽惯性、行内实付 Enter 保存 / Escape 取消与套餐下拉独立币种元数据
// ============================================================================
test('8. 指针拖拽惯性、行内实付保存/取消与高精度套餐下拉实时换算元数据', () => {
  const dom = createRichTestDom();
  let statePlan = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'pro', tierName: 'Google AI Pro', email: 'drag@example.com' },
    {
      subscriptionCountry: 'TR 土耳其',
      subscriptionRegion: 'TR 土耳其',
      region: 'TR 土耳其',
      subscriptionCurrency: 'USD',
      currency: 'USD',
      currencySource: 'custom',
      priceMode: 'custom',
      actualPricePaid: 18.5
    }
  );
  const savedAmounts = [];
  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.elementsById.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getPlanStatus: () => statePlan,
    onSaveInlineCustomAmount: (val) => {
      savedAmounts.push(val);
      statePlan = { ...statePlan, actualPricePaid: val };
    }
  });
  ctrl.syncPlanRedesignUi(statePlan);

  // 1) 行内实付编辑：Escape 取消不保存
  assert.equal(ctrl.beginInlinePriceEdit(), true);
  const inp1 = dom.elementsById.get('p-det-price').querySelector('input');
  assert.ok(inp1);
  inp1.value = '999';
  inp1.dispatch('keydown', { key: 'Escape' });
  assert.equal(savedAmounts.length, 0, '按 Escape 取消不得保存输入值');
  assert.equal(ctrl.isInlineEditing(), false);

  // 2) 行内实付编辑：Enter 确认保存
  assert.equal(ctrl.beginInlinePriceEdit(), true);
  const inp2 = dom.elementsById.get('p-det-price').querySelector('input');
  inp2.value = '15.25';
  inp2.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(savedAmounts, [15.25], '按 Enter 必须保存新的自定义实付金额');
  assert.equal(ctrl.isInlineEditing(), false);

  // 3) 滚轮指针拖拽惯性与点击非中心项平滑滚动居中
  const wheel = ctrl.openWheel('country', dom.elementsById.get('direct-region-trigger'));
  const startPos = wheel.pos;
  wheel.vpEl.dispatch('pointerdown', { button: 0, clientX: 180, clientY: 200, pointerId: 1 });
  wheel.vpEl.dispatch('pointermove', { clientX: 180, clientY: 148, pointerId: 1 });
  assert.ok(wheel.pos > startPos, '向上拖拽应使滚轮位置递增');
  assert.ok(wheel.dotEl.classList.contains('is-visible'), '拖拽时应显示触控圆点反馈');
  wheel.vpEl.dispatch('pointerup', { pointerId: 1 });
  assert.equal(wheel.dotEl.classList.contains('is-visible'), false, '释放拖拽应隐藏触控圆点');

  // 4) 自定义高精度套餐下拉选项元数据（TR 订阅国家 + USD 独立币种）
  const optFree = redesign.buildTierOptionDisplayMeta('free', statePlan, core, 'zh-CN');
  const optPro = redesign.buildTierOptionDisplayMeta('pro', statePlan, core, 'zh-CN');
  const optU5 = redesign.buildTierOptionDisplayMeta('ultra_5x', statePlan, core, 'zh-CN');
  const optU20 = redesign.buildTierOptionDisplayMeta('ultra_20x', statePlan, core, 'zh-CN');
  const optUltra = redesign.buildTierOptionDisplayMeta('ultra', statePlan, core, 'zh-CN');

  assert.equal(optFree.badgeText, 'FREE');
  assert.match(optFree.priceText, /\$0\/月 · 免费/);
  assert.equal(optPro.badgeText, 'PRO');
  assert.match(optPro.priceText, /^\$\d+(?:\.\d{2})?\/月$/);
  assert.equal(optU5.badgeText, '5x ULTRA');
  assert.equal(optU5.badgeCls, 'ag-pt-badge-ultra5');
  assert.equal(optU20.badgeText, '20x ULTRA');
  assert.equal(optU20.badgeCls, 'ag-pt-badge-ultra20');
  assert.equal(optUltra.badgeText, 'ULTRA');
  assert.match(optUltra.priceText, /\$99\.99–\$199\.99\/月/);

  ctrl.destroy();
});

// ============================================================================
// 9. 公共接线端到端校验：全局去钻石、meter-core 独立币种切套餐换算与 collector 偏好恢复
// ============================================================================
test('9. 公共接线端到端：全局去钻石图标、meter-core 独立币种换算与 collector 外观偏好持久化恢复', () => {
  // 1) 全局去钻石图标核验（template.html / i18n.js / 全部 17 个 locales/*.json）
  const tplSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'template.html'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
  assert.equal(tplSrc.includes('\uD83D\uDC8E'), false, 'template.html 严禁残留钻石图标');
  assert.equal(i18nSrc.includes('\uD83D\uDC8E'), false, 'i18n.js 严禁残留钻石图标');
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'))) {
    const raw = fs.readFileSync(path.join(localesDir, lf), 'utf8');
    assert.equal(raw.includes('\uD83D\uDC8E'), false, `locales/${lf} 严禁残留钻石图标`);
  }

  // 2) meter-core.js 独立币种切套餐金额按汇率正确换算（TR 土耳其 + 独立 USD）
  const liveUltra = { status: 'identified', tierKey: 'ultra', tierName: 'Google AI Ultra', email: 'indep@example.invalid' };
  const effU5 = core.resolveEffectivePlanStatus(liveUltra, {
    planTierOverride: 'ultra_5x',
    subscriptionCountry: 'TR 土耳其',
    subscriptionRegion: 'TR 土耳其',
    region: 'TR 土耳其',
    subscriptionCurrency: 'USD',
    currency: 'USD',
    currencySource: 'custom',
    priceMode: 'preset'
  });
  assert.equal(effU5.currency, 'USD');
  assert.equal(effU5.priceSource, 'preset_converted');
  assert.ok(effU5.actualPricePaid > 80 && effU5.actualPricePaid < 120, `TR ultra_5x 独立 USD 应约 $94.01，实际 ${effU5.actualPricePaid}`);

  const effU20 = core.resolveEffectivePlanStatus(liveUltra, {
    planTierOverride: 'ultra_20x',
    subscriptionCountry: 'TR 土耳其',
    subscriptionRegion: 'TR 土耳其',
    region: 'TR 土耳其',
    subscriptionCurrency: 'USD',
    currency: 'USD',
    currencySource: 'custom',
    priceMode: 'preset'
  });
  assert.equal(effU20.currency, 'USD');
  assert.equal(effU20.priceSource, 'preset_converted');
  assert.ok(effU20.actualPricePaid > 150 && effU20.actualPricePaid < 210, `TR ultra_20x 独立 USD 应约 $178.12，实际 ${effU20.actualPricePaid}`);

  // 3) collector 偏好字段持久化与非法值清洗
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-plan-prefs-persist-'));
  try {
    const email = 'prefs_restore@example.invalid';
    savePluginSettings({
      email,
      customPlan: {
        priceAnim: 'count',
        platinumPreset: 'champagnePt',
        goldPreset: 'neon',
        showDelta: false
      }
    }, { agDir: tmpDir });
    const loaded = getPluginSettings({ agDir: tmpDir, email });
    assert.equal(loaded.customPlan.priceAnim, 'count');
    assert.equal(loaded.customPlan.platinumPreset, 'champagnePt');
    assert.equal(loaded.customPlan.goldPreset, 'neon');
    assert.equal(loaded.customPlan.showDelta, false);

    const effWithPrefs = core.resolveEffectivePlanStatus(
      { ...liveUltra, email },
      loaded.customPlan,
      { currentEmail: email }
    );
    assert.deepEqual(effWithPrefs.planUiPrefs, {
      priceAnim: 'count',
      platinumPreset: 'champagnePt',
      goldPreset: 'neon',
      showDelta: false
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 10. 构建后 meter-renderer.js 沙箱端到端：四档联动、跨区解耦与独立币种切换
// ============================================================================
test('10. 构建后 meter-renderer.js 沙箱集成：setPlanTier、跨区解耦与独立币种切换', async () => {
  const builtRenderer = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(builtRenderer.includes('createPlanPageRedesignController'), '构建产物必须注入 plan-page-redesign 模块');

  const dom = createRichTestDom();
  const savedPayloads = [];
  const origCreate = dom.doc.createElement;
  dom.rootShadow.getElementById = (id) => {
    if (!dom.elementsById.has(id)) {
      const autoNode = origCreate('div');
      autoNode.setAttribute('id', id);
      dom.rootShadow.appendChild(autoNode);
    }
    return dom.elementsById.get(id);
  };
  const host = origCreate('div');
  host.setAttribute('id', 'ag-context-meter');
  host.attachShadow = () => {
    Object.defineProperty(dom.rootShadow, 'innerHTML', { set() { }, configurable: true });
    return dom.rootShadow;
  };
  let first = true;
  dom.doc.createElement = (tag) => {
    if (first) { first = false; return host; }
    return origCreate(tag);
  };
  dom.win.__APP_CONFIG__ = { csrfToken: 'test' };
  dom.win.contextMeterAPI = {
    scan: () => new Promise(() => { }),
    getSettings: async () => ({ ok: true, customPlan: null }),
    saveSettings: async (req) => {
      savedPayloads.push(req);
      return { ok: true, customPlan: req.customPlan };
    }
  };

  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: dom.doc,
    window: dom.win,
    __AGContextMeterCore: core,
    AbortController: global.AbortController,
    Date,
    performance: global.performance,
    setTimeout: (cb) => { if (typeof cb === 'function') setTimeout(cb, 0); return 1; },
    clearTimeout: () => { },
    setInterval: () => 1,
    clearInterval: () => { },
    fetch: () => new Promise(() => { }),
    requestAnimationFrame: dom.win.requestAnimationFrame,
    cancelAnimationFrame: dom.win.cancelAnimationFrame
  };
  vm.createContext(sandbox);
  vm.runInContext(builtRenderer, sandbox);

  const api = sandbox.__AGContextMeter;
  assert.ok(api && typeof api.setPlanTier === 'function', '渲染器必须暴露 setPlanTier');
  assert.ok(api.getPlanRedesignCtrl(), '渲染器必须初始化 planPageRedesignCtrl');

  // 初始化：TR 土耳其订阅 + TW 台湾账号 + Ultra 待选
  api.setTokenHistoryForTest({
    summary: { grandTotalTokens: 1000, todayTokens: 100 },
    rawPlanStatus: {
      status: 'identified',
      tierKey: 'ultra',
      tierName: 'Google AI Ultra',
      email: 'e2e@example.invalid',
      promptCredits: { available: 2500, monthly: 250000 },
      flowCredits: { available: 500, monthly: 750000 }
    },
    planStatus: core.resolveEffectivePlanStatus(
      { status: 'identified', tierKey: 'ultra', tierName: 'Google AI Ultra', email: 'e2e@example.invalid' },
      {
        accountRegion: 'TW 中国台湾',
        country: 'TW 中国台湾',
        subscriptionCountry: 'TR 土耳其',
        subscriptionRegion: 'TR 土耳其',
        region: 'TR 土耳其',
        subscriptionCurrency: 'TRY',
        currency: 'TRY',
        priceMode: 'preset'
      }
    )
  });

  // 1) 切 Ultra 5x -> 18K 白金材质 + 土耳其 5x 官方参考价 ₺4749.99
  api.setPlanTier('ultra_5x');
  assert.equal(dom.elementsById.get('plan-summary-bar').getAttribute('data-tier'), 'ultra5');
  assert.equal(dom.elementsById.get('plan-summary-tier-badge').textContent, '5x ULTRA');
  assert.equal(api.getPlanSettings().actualPricePaid, 4749.99);

  // 2) 修改账号所在地区为 JP -> 订阅国家仍为 TR、币种仍为 TRY、金额仍为 4749.99
  api.setCountry('JP 日本');
  assert.equal(api.getPlanSettings().country, 'JP 日本');
  assert.match(api.getPlanSettings().subscriptionRegion, /土耳其/);
  assert.equal(api.getPlanSettings().currency, 'TRY');
  assert.equal(api.getPlanSettings().actualPricePaid, 4749.99);

  // 3) 独立切币种为 USD -> 保留 TR 订阅国家，按汇率换算成 USD，且切 ultra_20x 时继续按汇率重算
  api.setCurrency('USD');
  const afterCur = api.getPlanSettings();
  assert.equal(afterCur.currency, 'USD');
  assert.match(afterCur.subscriptionRegion, /土耳其/);
  assert.ok(afterCur.actualPricePaid > 80 && afterCur.actualPricePaid < 120, `TR 5x 独立 USD 换算应约 $94.01，实际 ${afterCur.actualPricePaid}`);

  api.setPlanTier('ultra_20x');
  const afterU20 = api.getPlanSettings();
  assert.equal(dom.elementsById.get('plan-summary-bar').getAttribute('data-tier'), 'ultra20');
  assert.equal(afterU20.currency, 'USD');
  assert.ok(afterU20.actualPricePaid > 150 && afterU20.actualPricePaid < 210, `TR 20x 独立 USD 换算应约 $178.12，实际 ${afterU20.actualPricePaid}`);

  // 4) 切 Free -> 0 元无 NaN
  api.setPlanTier('free');
  assert.equal(dom.elementsById.get('plan-summary-bar').getAttribute('data-tier'), 'free');
  assert.equal(api.getPlanSettings().actualPricePaid, 0);

  api.dispose();
});

test('11. 第三轮第 3 项：3D 滚轮点击全部 7 大洲筛选不关窗、按住拖出卡片松手不关窗且防误确认、真正外部点击关闭', () => {
  const dom = createRichTestDom();
  let confirmedItems = [];
  const ps = core.resolveEffectivePlanStatus(
    { status: 'identified', tierKey: 'ultra_20x', tierName: 'Google AI Ultra 20x', email: 'wheel@example.invalid' },
    { subscriptionCountry: 'US', subscriptionRegion: 'US', region: 'US', subscriptionCurrency: 'USD', currency: 'USD', priceMode: 'preset' }
  );
  const ctrl = redesign.createPlanPageRedesignController({
    win: dom.win,
    doc: dom.doc,
    getShadowRoots: () => [dom.rootShadow],
    getEl: (id) => dom.elementsById.get(id) || null,
    getCore: () => core,
    getLang: () => 'zh-CN',
    getTheme: () => 'dark',
    getPlanStatus: () => ps,
    onSelectBillingCountry: (item) => confirmedItems.push(item.code)
  });
  ctrl.bindDomEvents();

  const wheel = ctrl.openWheel('country', dom.elementsById.get('direct-region-trigger'));
  assert.ok(wheel, '必须打开 3D 滚轮');

  // 1) 点击全部 7 个大洲/地区分组按钮，绝不误关窗口
  const chips = wheel.chipsEl.querySelectorAll('.ag-pw-chip');
  assert.equal(chips.length, 7, '应存在全部 7 个大洲/地区分组按钮');
  for (const chip of chips) {
    const grp = chip.getAttribute('data-grp');
    dom.doc.dispatchDoc('pointerdown', { target: chip, composedPath: () => [chip, wheel.chipsEl, wheel.cardEl] });
    wheel.chipsEl.dispatch('click', { target: chip, composedPath: () => [chip, wheel.chipsEl, wheel.cardEl] });
    dom.doc.dispatchDoc('pointerup', { target: chip, composedPath: () => [chip, wheel.chipsEl, wheel.cardEl] });
    dom.doc.dispatchDoc('click', { target: chip, composedPath: () => [chip, wheel.chipsEl, wheel.cardEl] });
    assert.ok(ctrl.getActiveWheel(), `点击大洲分组 ${grp} 后滚轮必须保持打开`);
    assert.equal(wheel.group, grp);
  }
  // 切回 all 以便拖拽测试有足够条目
  const allChip = chips[0];
  wheel.chipsEl.dispatch('click', { target: allChip, composedPath: () => [allChip, wheel.chipsEl, wheel.cardEl] });
  assert.ok(wheel.items.length > 10);

  // 2) 在滚轮视口内 pointerdown -> 拖出卡片外松手 -> 触发外部合成 click，绝不关窗且不误确认
  const startPos = wheel.pos;
  dom.doc.dispatchDoc('pointerdown', { target: wheel.vpEl, composedPath: () => [wheel.vpEl, wheel.cardEl] });
  wheel.vpEl.dispatch('pointerdown', { button: 0, clientX: 180, clientY: 220, pointerId: 7 });
  assert.ok(wheel.vpEl.classList.contains('is-dragging'), '拖拽中视口应带 is-dragging 状态类');
  wheel.vpEl.dispatch('pointermove', { clientX: 180, clientY: 110, pointerId: 7 });
  assert.ok(wheel.pos > startPos + 1, '向上拖动应平滑增加滚轮位移');
  assert.equal(wheel.dragMoved, true);
  // 拖出卡片边界松手
  const outsideNode = dom.doc.createElement('div');
  dom.doc.dispatchDoc('pointerup', { target: outsideNode, composedPath: () => [outsideNode, dom.doc.body] });
  wheel.vpEl.dispatch('pointerup', { pointerId: 7 });
  assert.equal(wheel.vpEl.classList.contains('is-dragging'), false, '松手后应移除 is-dragging');
  // 紧接着松手产生的外部合成 click
  dom.doc.dispatchDoc('click', { target: outsideNode, composedPath: () => [outsideNode, dom.doc.body] });
  assert.ok(ctrl.getActiveWheel(), '滚轮内按下并拖出边界松手产生的合成 click 绝不能关闭滚轮');
  assert.equal(ctrl.isWheelPointerActive(), true, '松手保护窗内 isWheelPointerActive 应返回 true 防止 dropdown.js 误关');
  // 拖拽后紧接着 item click 不应误确认
  const firstItemNode = wheel.nodes[0];
  if (firstItemNode) firstItemNode.dispatch('click', { target: firstItemNode });
  assert.equal(confirmedItems.length, 0, '拖拽松手后的合成 click 不得误触确认选择');

  // 3) 等保护窗过期后，真正在外部点击（pointerdown + click 均在外部）应正常关闭
  ctrl.closeWheel({ restoreFocus: false });
  const wheel2 = ctrl.openWheel('country', dom.elementsById.get('direct-region-trigger'));
  assert.ok(wheel2);
  dom.doc.dispatchDoc('pointerdown', { target: outsideNode, composedPath: () => [outsideNode, dom.doc.body] });
  dom.doc.dispatchDoc('pointerup', { target: outsideNode, composedPath: () => [outsideNode, dom.doc.body] });
  dom.doc.dispatchDoc('click', { target: outsideNode, composedPath: () => [outsideNode, dom.doc.body] });
  assert.equal(ctrl.getActiveWheel(), null, '起点与点击均在滚轮外时应正常关闭弹窗');

  // 4) 验证 dropdown.js 已接入 composedPath 与 isEventInsidePlanWheelOrDropdown 保护
  const dropdownSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'dropdown.js'), 'utf8');
  assert.match(dropdownSrc, /function isEventInsidePlanWheelOrDropdown/, 'dropdown.js 必须使用统一 composedPath 滚轮防误关检查');
  assert.match(dropdownSrc, /ag-pw-card/, 'dropdown.js 必须放行 .ag-pw-card 路径');
  assert.match(dropdownSrc, /isWheelPointerActive/, 'dropdown.js 必须尊重滚轮拖拽保护窗');

  ctrl.dispose();
});

test('12. 第三轮第 4 项：共享金属铁牌 API 准确区分付费与 Free 档位、生成深浅主题与预设 CSS 并派发实时材质同步事件', () => {
  const m20 = redesign.resolveAccountVisualTierMeta(
    { email: 'a@example.com', isActive: true, planLabel: 'Google AI Ultra' },
    { email: 'a@example.com', planTierOverride: 'ultra_20x', multiplier: 20 },
    core
  );
  assert.equal(m20.visualTier, 'ultra20');
  assert.equal(m20.badgeLabel, '20x ULTRA');
  assert.equal(m20.isPaid, true);

  const m5 = redesign.resolveAccountVisualTierMeta(
    { email: 'b@example.com', isActive: false, planLabel: 'Google AI Ultra 5x' },
    null,
    core
  );
  assert.equal(m5.visualTier, 'ultra5');
  assert.equal(m5.badgeLabel, '5x ULTRA');
  assert.equal(m5.isPaid, true);

  const mPro = redesign.resolveAccountVisualTierMeta(
    { email: 'c@example.com', isActive: false, tierCode: 'PRO', planLabel: 'Google AI Pro' },
    null,
    core
  );
  assert.equal(mPro.visualTier, 'pro');
  assert.equal(mPro.badgeLabel, 'PRO');
  assert.equal(mPro.isPaid, true);

  const mFree = redesign.resolveAccountVisualTierMeta(
    { email: 'd@example.com', isActive: false, tierCode: 'FREE', planLabel: 'Free' },
    null,
    core
  );
  assert.equal(mFree.visualTier, 'free');
  assert.equal(mFree.badgeLabel, 'FREE');
  assert.equal(mFree.isPaid, false);

  const mUnk = redesign.resolveAccountVisualTierMeta({ email: 'e@example.com', isActive: false }, null, core);
  assert.equal(mUnk.unknown, true);
  assert.equal(mUnk.isPaid, false);

  // 切号防串档回归：新活跃账号为 Pro，但全局 planStatus 仍残留旧 20x 账号 email 时，绝不得错套 20x ULTRA
  const mCrossAccPro = redesign.resolveAccountVisualTierMeta(
    { email: 'pro.active@example.com', isActive: true, tierCode: 'PRO', planLabel: 'Google AI Pro' },
    { email: 'old.ultra20@example.com', tierKey: 'ultra', multiplier: 20, tierName: 'Google AI Ultra' },
    core
  );
  assert.equal(mCrossAccPro.visualTier, 'pro');
  assert.equal(mCrossAccPro.badgeLabel, 'PRO');

  const sharedCss = redesign.buildMetallicTierBadgeCss({
    scope: '',
    lightScope: ':host([data-theme="light"]), :host([data-panel-tone="light"])'
  });
  assert.match(sharedCss, /data-tier="ultra20"/);
  assert.match(sharedCss, /data-platinum-preset="pt950"/);
  assert.match(sharedCss, /data-gold-preset="neon"/);
  assert.match(sharedCss, /repeating-linear-gradient\(118deg/);
  // 多重 lightScope 必须对每一项都正确拼接 .ag-plan-tier-badge，防止切换浅色主题漏命中
  assert.match(sharedCss, /:host\(\[data-theme="light"\]\)\s+\.ag-plan-tier-badge\[data-tier="ultra20"\]/);
  assert.match(sharedCss, /:host\(\[data-panel-tone="light"\]\)\s+\.ag-plan-tier-badge\[data-tier="ultra20"\]/);
  assert.doesNotMatch(sharedCss, /:host\(\[data-theme="light"\]\),\s*:host\(\[data-panel-tone="light"\]\)\s+\.ag-plan-tier-badge/);

  // 深色主题所有档位铁牌严格使用白字 #ffffff，浅色主题严格使用黑字 #141418
  for (const tier of ['free', 'pro', 'ultra5', 'ultra20']) {
    const darkBlock = new RegExp(`\\.ag-plan-tier-badge\\[data-tier="${tier}"\\][^{]*\\{[^}]*--t-badge-fg:\\s*#ffffff;`);
    const lightBlock = new RegExp(`:host\\(\\[data-theme="light"\\]\\)\\s+\\.ag-plan-tier-badge\\[data-tier="${tier}"\\][^{]*\\{[^}]*--t-badge-fg:\\s*#141418;`);
    assert.match(sharedCss, darkBlock, `${tier} 深色铁牌必须使用白字 #ffffff`);
    assert.match(sharedCss, lightBlock, `${tier} 浅色铁牌必须使用黑字 #141418`);
  }

  // 防止账号设置页旧 .is-ultra/.is-pro/.is-free 样式覆写金属铁牌（.ag-plan-tier-badge）
  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(settingsUiSrc, /\.ag-ac-mini-tag\.is-ultra:not\(\.ag-plan-tier-badge\)/);
  assert.match(settingsUiSrc, /\.ag-ac-mini-tag\.is-pro:not\(\.ag-plan-tier-badge\)/);
  assert.match(settingsUiSrc, /\.ag-ac-mini-tag\.is-free:not\(\.ag-plan-tier-badge\)/);
});

test('13. 订阅美区不跳回欧洲回归：滚轮非中心行单击一步确认 US 美国，且显式订阅国家优先于宿主探测 EU 欧洲', () => {
  const dom = createRichTestDom();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-us-not-eu-'));
  try {
    const email = 'echenge0209@example.invalid';
    // 模拟宿主 rawLive 带有探测地区 EU 欧洲，且用户当前处于 EU 欧洲 + 独立币种 USD ($246.18)
    const rawLiveWithEu = {
      status: 'identified',
      tierKey: 'ultra',
      multiplier: 20,
      tierName: 'Google AI Ultra 20x',
      email,
      country: 'EU 欧洲',
      region: 'EU 欧洲',
      currency: 'EUR'
    };
    let currentPs = core.resolveEffectivePlanStatus(rawLiveWithEu, {
      accountRegion: 'US 美国',
      country: 'US 美国',
      subscriptionCountry: 'EU 欧洲',
      subscriptionRegion: 'EU 欧洲',
      region: 'EU 欧洲',
      subscriptionCurrency: 'USD',
      currency: 'USD',
      currencySource: 'custom',
      priceMode: 'preset'
    }, { currentEmail: email });

    assert.equal(currentPs.country, 'US 美国', '显式选择的账号地区 US 美国不得被 rawLive 的 EU 欧洲覆盖');
    assert.equal(currentPs.subscriptionCountry, 'EU 欧洲');
    assert.equal(currentPs.currency, 'USD');

    let capturedSlots = 0;
    const confirmedCodes = [];
    const ctrl = redesign.createPlanPageRedesignController({
      win: dom.win,
      doc: dom.doc,
      getShadowRoots: () => [dom.rootShadow],
      getEl: (id) => dom.elementsById.get(id) || null,
      getCore: () => core,
      getLang: () => 'zh-CN',
      getTheme: () => 'dark',
      getPlanStatus: () => currentPs,
      onSelectBillingCountry: (item) => {
        confirmedCodes.push(item.code);
        const preset = core.findRegionPreset(item.code);
        const refLookup = core.getRegionPlanReferencePrice(preset, 'ultra_20x');
        const nextCustom = {
          accountRegion: 'US 美国',
          country: 'US 美国',
          subscriptionCountry: `${preset.id} ${preset.name}`,
          subscriptionRegion: `${preset.id} ${preset.name}`,
          region: `${preset.id} ${preset.name}`,
          subscriptionCurrency: refLookup.currency,
          currency: refLookup.currency,
          currencySource: 'preset_region',
          actualPricePaid: refLookup.monthlyPrice,
          priceMode: 'preset',
          priceSource: refLookup.source,
          planTierOverride: 'ultra_20x'
        };
        savePluginSettings({ email, customPlan: nextCustom }, { agDir: tmpDir });
        const saved = getPluginSettings({ agDir: tmpDir, email });
        currentPs = core.resolveEffectivePlanStatus(rawLiveWithEu, saved.customPlan, { currentEmail: email });
      }
    });
    ctrl.bindDomEvents();

    const wheel = ctrl.openWheel('country', dom.elementsById.get('direct-region-trigger'));
    assert.ok(wheel, '应打开订阅国家滚轮弹窗');
    wheel.vpEl.setPointerCapture = () => { capturedSlots += 1; };

    // 切换到「美洲」分组（当前 EU 不在美洲分组，默认应跳过 AUTO 停在首个真实国家，切回常用亦可直接单击任意非中心行）
    const hotChip = wheel.chipsEl.querySelectorAll('.ag-pw-chip').find((c) => c.getAttribute('data-grp') === 'hot');
    wheel.chipsEl.dispatch('click', { target: hotChip, composedPath: () => [hotChip, wheel.chipsEl, wheel.cardEl] });
    assert.equal(wheel.items[Math.round(wheel.pos)].code, 'EU', '切换至包含当前国家的常用分组时应保持指向当前已选国家 EU');

    // 用户直接用鼠标单击非中心行 US 美国（无需双击，且 pointerdown 不得提前 setPointerCapture 吞点击）
    const usIdx = wheel.items.findIndex((x) => x.code === 'US');
    assert.ok(usIdx >= 0 && usIdx !== Math.round(wheel.pos), 'US 美国此时处于非中心行');
    const usNode = wheel.nodes[usIdx];
    wheel.vpEl.dispatch('pointerdown', { button: 0, clientX: 160, clientY: 120, pointerId: 9, target: usNode });
    assert.equal(capturedSlots, 0, 'pointerdown 阶段绝不可提前 setPointerCapture 吞没子项点击');
    // 模拟真实 Chromium：pointerdown preventDefault 后即便子项未收到原生 click，松手 pointerup 也必须一步选中确认 US
    wheel.vpEl.dispatch('pointerup', { button: 0, clientX: 160, clientY: 121, pointerId: 9, target: usNode });

    assert.deepEqual(confirmedCodes, ['US'], '单击非中心行 US 美国应一步直接确认 US 并关闭弹窗');
    assert.equal(ctrl.getActiveWheel(), null, '确认后弹窗应立即关闭');
    assert.equal(currentPs.subscriptionCountry, 'US 美国', '保存后订阅国家必须稳定为 US 美国，绝不跳回 EU 欧洲');
    assert.equal(currentPs.regionSource, 'custom');
    assert.equal(currentPs.currency, 'USD', '订阅币种必须稳定为 USD，绝不被洗成 EUR');
    assert.equal(currentPs.actualPricePaid, 199.99, 'Ultra 20x 美区官方参考价应为 $199.99');

    ctrl.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
