'use strict';

// v0.9.1 第五轮：2D Skyline 紧凑自动排版 + 卡内 @container 自适应

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
const GRID_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'dashboard-grid.js'), 'utf8');
const STYLES_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');

test('Skyline side-by-side magnet previews and releases past the verified packing boundary', () => {
  const api = harness().sandbox.__AGContextMeter;
  const boxes = [{ x: 0, y: 0, w: 295, h: 220 }, { x: 305, y: 0, w: 277, h: 220 }];
  const drag = { gridW: 600, gridLeft: 305, gridTop: 0, startW: 277, startH: 220, neighbors: [boxes[0]] };
  const guide = (w, fromLeft = false) => api.getCockpitResizeGuidesForTest(
    { ...drag, fromLeft }, boxes, 1, w, 220, Math.min(305, 600 - w), 0).x;
  assert.equal(guide(276).pair, true);
  assert.equal(guide(276).snapped, false);
  assert.equal(guide(301).size, 295);
  assert.equal(guide(301, true).snapped, true);
  assert.equal(guide(320).snapped && guide(320).pair, false);
  assert.equal(api.packSkylineBoxesForTest([{ w: 295, h: 220 }, { w: 295, h: 220 }], 600, 10)[1].y, 0);
  assert.equal(api.packSkylineBoxesForTest([{ w: 295, h: 220 }, { w: 296, h: 220 }], 600, 10)[1].y, 230);
});

function ruleOf(css, selector) {
  const needle = selector.replace(/\s*\{\s*$/, '') + ' {';
  const idx = css.indexOf(needle);
  if (idx < 0) return '';
  const open = css.indexOf('{', idx);
  const close = css.indexOf('}', open);
  if (open < 0 || close < 0) return '';
  return css.slice(open + 1, close);
}

function harness({ gestures = false } = {}) {
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();
  const element = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '', opacity: '', position: '', top: '', left: '', right: '', bottom: '',
        width: '', height: '', gridColumn: '', justifySelf: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) {
          props.delete(k);
          this[k.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = '';
        },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [], hidden: false, textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) { const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean); if (!cur.includes(c)) cur.push(c); attrs.set('class', cur.join(' ')); },
        remove(c) { attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c).join(' ')); },
        toggle(c, on) { if (on === undefined) on = !this.contains(c); if (on) this.add(c); else this.remove(c); },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      addEventListener(type, fn) { if (!listeners.has(el)) listeners.set(el, new Map()); listeners.get(el).set(type, fn); },
      removeEventListener(type) { listeners.get(el)?.delete(type); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id' && v) docElements.set(String(v), el); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      remove() { if (el.parentElement) el.parentElement.children = el.parentElement.children.filter(child => child !== el); },
      appendChild(x) { if (x) { x.parentElement = el; el.children.push(x); } },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      closest() { return null; },
      replaceChildren() { el.children = []; },
      click() { listeners.get(el)?.get('click')?.(); },
      getBoundingClientRect() { return { left: 100, top: 100, width: 80, height: 28, right: 180, bottom: 128 }; },
      trigger(type, ev = {}) { listeners.get(el)?.get(type)?.(ev); }
    };
    return el;
  };

  const host = element();
  const overlays = element();
  host.attachShadow = () => (host.shadowRoot ||= {
    set innerHTML(value) { },
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    appendChild: overlays.appendChild,
    querySelectorAll(selector) { return selector === '.ag-widget-resize-badge' ? overlays.children : []; },
    querySelector() { return null; },
    addEventListener(type, fn) { if (!listeners.has(host)) listeners.set(host, new Map()); listeners.get(host).set(type, fn); },
    removeEventListener() { }
  });

  const scans = [], timers = [];
  const docListeners = new Map();
  const pointerListeners = new Map();
  const frames = new Map();
  const observations = new Map();
  let nextFrame = 0;
  const storageMap = new Map();
  const lStore = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); },
    clear() { storageMap.clear(); }
  };

  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      createElement: () => element(),
      getElementById: id => docElements.get(id) || null,
      documentElement: { appendChild() { } },
      addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
      removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      hidden: false
    },
    window: {
      innerWidth: 1440,
      innerHeight: 900,
      __APP_CONFIG__: { csrfToken: 'test' },
      contextMeterAPI: { scan: id => new Promise(resolve => scans.push({ id, resolve })) },
      matchMedia: () => ({ matches: false })
    },
    localStorage: lStore,
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() { },
    setInterval(callback) { timers.push(callback); return 1; },
    clearInterval() { },
    fetch: () => new Promise(() => { })
  };

  let first = true;
  sandbox.document.createElement = () => {
    if (first) { first = false; return host; }
    return element();
  };

  vm.createContext(sandbox);
  if (gestures) {
    Object.assign(sandbox.window, {
      addEventListener(type, fn) { pointerListeners.set(type, fn); },
      removeEventListener(type, fn) { if (pointerListeners.get(type) === fn) pointerListeners.delete(type); },
      getComputedStyle: () => ({ columnGap: '10px' })
    });
    sandbox.requestAnimationFrame = fn => { frames.set(++nextFrame, fn); return nextFrame; };
    sandbox.cancelAnimationFrame = id => frames.delete(id);
    sandbox.MutationObserver = class {
      constructor(fn) { this.fn = fn; }
      observe(target) { observations.set(target, this.fn); }
      disconnect() { }
    };
    const grid = host.attachShadow().getElementById('ctx-bento-grid');
    const panel = host.attachShadow().getElementById('panel');
    const pane = host.attachShadow().getElementById('pane-ctx-session');
    grid.closest = selector => selector === '#pane-ctx-session' ? pane : panel;
  }
  vm.runInContext(source, sandbox);

  return {
    sandbox,
    host,
    elements,
    element,
    lStore,
    pointer: (type, e) => pointerListeners.get(type)?.(e),
    notifyHidden: node => observations.get(node)?.([{ target: node }]),
    flushFrames() {
      for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(16);
    },
    flush: () => new Promise(resolve => setImmediate(resolve)),
    finishScan(i = 0) {
      scans[i]?.resolve({
        ok: true,
        data: {
          session: {
            groups: Object.fromEntries(['user', 'assistant', 'thinking', 'tools', 'summaries', 'system', 'definitions'].map(k => [k, core.empty()])),
            total: { chars: 100, low: 10, high: 50 },
            attachmentTotal: core.empty(),
            attachments: [],
            unknownFiles: 0,
            steps: 10,
            userMessages: 2,
            assistantMessages: 3
          },
          scannedAt: Date.now(),
          latest: null
        }
      });
    }
  };
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test('两张自由宽卡并排拼行且不重叠', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    // 660 宽容器、10px 间距，两张 320 宽卡必须落在同一行
    const placed = api.packSkylineBoxesForTest([{ w: 320, h: 260 }, { w: 320, h: 300 }], 660, 10);
    assert.equal(placed.length, 2);
    assert.equal(placed[0].y, 0);
    assert.equal(placed[1].y, 0, '两张窄卡必须错落拼在同一行，不得各自独占一行');
    assert.equal(placed[1].x, 330, '第二张必须紧贴第一张右侧并留出 10px 间距');
    assert.equal(overlaps(placed[0], placed[1]), false, '并排卡严禁重叠');

    // 第三张放不下时自动折行
    const three = api.packSkylineBoxesForTest([{ w: 320, h: 260 }, { w: 320, h: 260 }, { w: 320, h: 200 }], 660, 10);
    assert.equal(three[2].x, 0, '放不下必须折行到左侧起始');
    assert.equal(three[2].y, 270, '折行后的 y 必须紧接上一行底部加间距');
    for (let i = 0; i < three.length; i++) {
      for (let j = i + 1; j < three.length; j++) {
        assert.equal(overlaps(three[i], three[j]), false, `卡 ${i} 与卡 ${j} 严禁重叠`);
      }
    }
  } finally {
    api.dispose();
  }
});

test('高度变化自动下推、行尾碎缝贴齐、任意组合零重叠', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    // 前卡变高必须把后续卡整体下推
    const short = api.packSkylineBoxesForTest([{ w: 600, h: 200 }, { w: 600, h: 200 }], 620, 10);
    const tall = api.packSkylineBoxesForTest([{ w: 600, h: 400 }, { w: 600, h: 200 }], 620, 10);
    assert.equal(short[1].y, 210);
    assert.equal(tall[1].y, 410, '前卡自然高度变大后，后卡必须被自动下推');

    // 行尾 < 24px 缝隙贴齐右缘，> 24px 保持原宽
    const sliver = api.packSkylineBoxesForTest([{ w: 400, h: 100 }, { w: 205, h: 100 }], 620, 10);
    const sliverRight = Math.max(...sliver.map(p => p.x + p.w));
    assert.ok(Math.abs(sliverRight - 620) < 0.51, `行尾碎缝必须贴齐右缘，实际右缘 ${sliverRight}`);
    const wideGap = api.packSkylineBoxesForTest([{ w: 300, h: 100 }], 620, 10);
    assert.equal(wideGap[0].w, 300, '缝隙较大时不得强行拉伸');

    // 随机组合的通用无重叠保证
    const combos = [
      [{ w: 300, h: 180 }, { w: 300, h: 240 }, { w: 300, h: 200 }],
      [{ w: 200, h: 500 }, { w: 400, h: 200 }, { w: 610, h: 150 }],
      [{ w: 610, h: 120 }, { w: 200, h: 300 }, { w: 200, h: 300 }, { w: 200, h: 260 }],
      [{ w: 150, h: 90 }, { w: 150, h: 90 }, { w: 300, h: 90 }, { w: 600, h: 90 }]
    ];
    for (const combo of combos) {
      const out = api.packSkylineBoxesForTest(combo, 620, 10);
      for (let i = 0; i < out.length; i++) {
        assert.ok(out[i].x >= 0 && out[i].x + out[i].w <= 620 + 0.51, `卡 ${i} 不得横向溢出`);
        for (let j = i + 1; j < out.length; j++) {
          assert.equal(overlaps(out[i], out[j]), false, `组合内卡 ${i} 与卡 ${j} 严禁重叠`);
        }
      }
    }
  } finally {
    api.dispose();
  }
});

test('窄容器收敛单列 100% 宽，宽容器按 widthRatio 换算像素宽', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    // < 520px 容器：无论比例如何一律单列满宽并纵向堆叠
    const narrow = api.packSkylineBoxesForTest([{ w: 300, h: 200 }, { w: 180, h: 200 }], 480, 10);
    assert.equal(narrow[0].w, 480, '窄容器必须收敛为单列满宽');
    assert.equal(narrow[1].w, 480, '窄容器下第二张也必须满宽');
    assert.equal(narrow[1].x, 0);
    assert.equal(narrow[1].y, 210, '窄容器必须纵向堆叠');

    // 宽容器：widthRatio 精确换算
    assert.equal(api.resolveSkylineCardWidthForTest({ widthRatio: 0.5 }, 800, 10), 400);
    assert.equal(api.resolveSkylineCardWidthForTest({ widthRatio: 0.25 }, 800, 10), 200);
    // 旧 span 配置向下兼容
    assert.equal(api.resolveSkylineCardWidthForTest({ span: 6 }, 800, 10), 395);
    assert.equal(api.resolveSkylineCardWidthForTest({ span: 12 }, 800, 10), 800);
    // 窄容器下即使有比例也强制满宽
    assert.equal(api.resolveSkylineCardWidthForTest({ widthRatio: 0.3 }, 480, 10), 480);
  } finally {
    api.dispose();
  }
});

test('卡内自适应与 2D 排版样式契约齐全', () => {  // 2D 排版接管定位
  const skylineGrid = ruleOf(STYLES_SOURCE, '#pane-ctx-session .ctx-cockpit-grid[data-layout-engine="skyline"]');
  assert.match(skylineGrid, /display:\s*block/, 'skyline 模式下网格必须退化为普通块容器');
  const skylineCard = ruleOf(STYLES_SOURCE, '#pane-ctx-session .ctx-cockpit-grid[data-layout-engine="skyline"] > .ctx-widget-card');
  assert.match(skylineCard, /position:\s*absolute/, 'skyline 模式下卡片必须绝对定位');
  assert.match(skylineCard, /box-sizing:\s*border-box/);

  // 卡内三档宽度属性
  assert.match(GRID_SOURCE, /data-card-size/, '必须按实测宽度写入 data-card-size 档位');
  assert.match(GRID_SOURCE, /'compact'/, '必须存在 compact 档');
  assert.match(GRID_SOURCE, /'regular'/, '必须存在 regular 档');
  assert.match(GRID_SOURCE, /COCKPIT_CARD_COMPACT_MAX = 360/, 'compact 档阈值必须为 360px');

  // 卡内窄态容器查询
  assert.match(STYLES_SOURCE, /@container ctx-widget \(max-width: 360px\)/, '必须存在 360px 卡内容器查询');
  assert.match(STYLES_SOURCE, /@container ctx-widget \(max-width: 360px\)[\s\S]{0,240}\.ctx-token-breakdown-visual\s*\{[\s\S]{0,160}flex-direction:\s*column/,
    'Token 构成与费用卡变窄时环形图与图例必须转为上下堆叠');
  assert.match(STYLES_SOURCE, /@container ctx-widget \(max-width: 360px\)[\s\S]{0,600}\.ctx-kpi-link-pills/, '窄态下 KPI 联动胶囊必须转纵向');
  assert.match(STYLES_SOURCE, /container:\s*ctx-widget\s*\/\s*inline-size/, '卡片必须是 inline-size 容器');

  // 结构兜底：flex 纵向 + 内容区独立滚动
  const cardRule = ruleOf(STYLES_SOURCE, '#pane-ctx-session .ctx-widget-card');
  assert.match(cardRule, /display:\s*flex/);
  assert.match(cardRule, /flex-direction:\s*column/);
  assert.match(cardRule, /overflow:\s*hidden/);
  const bodyRule = ruleOf(STYLES_SOURCE, '#pane-ctx-session .ctx-widget-body');
  assert.match(bodyRule, /flex:\s*1 1 auto/, '内容区必须吃掉剩余空间');
  assert.match(bodyRule, /min-height:\s*0/, '内容区必须允许收缩才不会被腰斩');
  assert.match(bodyRule, /overflow-y:\s*auto/, '内容区必须可独立内滚');
  const hdrRule = ruleOf(STYLES_SOURCE, '#pane-ctx-session .ctx-widget-hdr');
  assert.match(hdrRule, /flex-shrink:\s*0/, '标题栏不得被压缩');

  // 重排防护：ResizeObserver 触发重新排版 + 拖动中不写位置
  assert.match(GRID_SOURCE, /needsRepack = true/, '卡片自然高度变化必须触发重新排版');
  assert.match(GRID_SOURCE, /if \(state\.disposed \|\| activeDrag\) return;/, '拖动中必须跳过重排以免抖动');
  assert.match(
    GRID_SOURCE,
    /(?:grid\.style\.height\s*=\s*`\$\{Math\.max\(0,\s*maxBottom\)\}px`|const\s+nextGridH\s*=\s*`\$\{Math\.max\(0,\s*maxBottom\)\}px`[\s\S]{0,120}grid\.style\.height\s*=\s*nextGridH)/,
    '必须同步更新容器总高度防重叠'
  );
});

test('v0.9.1 第十轮 / E: 初始宽 0 不接管，面板延迟打开变宽后自动切入 skyline', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    const grid = h.elements.get('ctx-bento-grid');
    assert.ok(grid, '必须有 ctx-bento-grid 容器');
    const mkCard = (id) => {
      const card = h.sandbox.document.createElement('div');
      card.setAttribute('data-widget-id', id);
      card.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 180, right: 0, bottom: 180 });
      grid.appendChild(card);
      return card;
    };
    const cardA = mkCard('overview-kpi');
    const cardB = mkCard('token-breakdown');

    // 1) 面板未展开：网格宽 0，绝不能落到绝对定位
    grid.clientWidth = 0;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 });
    api.applyCockpitLayoutForTest();
    assert.equal(grid.getAttribute('data-layout-engine'), null, '宽度为 0 时不得标记 skyline');
    assert.equal(cardA.style.position || '', '', '宽度为 0 时卡片必须留在常规流，不能绝对定位');

    // 2) 面板延迟打开：宽度变为 700，必须立即切入 skyline
    grid.clientWidth = 700;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 700, height: 400, right: 700, bottom: 400 });
    cardA.getBoundingClientRect = () => ({ left: 0, top: 0, width: 700, height: 200, right: 700, bottom: 200 });
    cardB.getBoundingClientRect = () => ({ left: 0, top: 210, width: 340, height: 200, right: 340, bottom: 410 });
    api.applyCockpitLayoutForTest();
    assert.equal(grid.getAttribute('data-layout-engine'), 'skyline', '宽度就绪后必须自动切入 skyline');
    assert.equal(cardA.style.position, 'absolute', '切入 skyline 后卡片必须绝对定位');
    assert.ok(cardA.style.width.endsWith('px'), '切入后必须写入像素宽');
    assert.ok(cardA.getAttribute('data-card-size'), '切入后必须写入 data-card-size 档位');
    assert.ok(Number(String(grid.style.height).replace('px', '')) > 0, '必须同步容器总高度');
  } finally {
    api.dispose();
  }
});

test('v0.9.1 第20轮 / A: Skyline 拖拽保持 absolute 不切 fixed，结束清理并重排', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.match(src, /const skylineEngine = grid\.getAttribute\?\.\('data-layout-engine'\) === 'skyline';/,
    'Skyline 拖拽必须先判定排版引擎');
  assert.match(src, /if \(skylineEngine\) \{\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*card\.style\.position = 'absolute';/,
    'Skyline 下必须保持 absolute，严禁切 fixed');
  assert.match(src, /card\.style\.zIndex = '100';/, 'Skyline 拖拽只抬 z-index');
  assert.match(src, /card\.style\.willChange = 'translate';/, '必须用 translate 跟随指针');
  // 清理兜底
  assert.match(src, /c\.style\.removeProperty\?\.\('translate'\);/, '结束时必须清 translate');
  assert.match(src, /c\.style\.removeProperty\?\.\('will-change'\);/, '结束时必须清 will-change');
  assert.match(src, /c\.style\.removeProperty\?\.\('pointer-events'\);/, '结束时必须恢复 pointer-events');
  assert.match(src, /applyCockpitLayoutToDom\(\{ renderManager: false \}\);\s*\}\s*\} catch \{ \}/,
    '结束时必须触发一次 Skyline 重排落位');
  assert.match(src, /grid\.removeAttribute\?\.\('data-gesture-height-locked'\);/, '必须解除高度锁');
});

function mountGestureGrid(h, width = 440) {
  const grid = h.elements.get('ctx-bento-grid');
  h.elements.get('panel').hidden = false;
  h.elements.get('pane-ctx-session').hidden = false;
  grid.offsetWidth = grid.clientWidth = width;
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: 900, width, height: 900 });
  grid.insertBefore = (card, reference) => {
    grid.children = grid.children.filter(child => child !== card);
    const index = reference ? grid.children.indexOf(reference) : grid.children.length;
    grid.children.splice(index, 0, card);
  };
  const cards = ['overview-kpi', 'token-breakdown', 'timing-speed'].map(id => {
    const card = h.element();
    card.setAttribute('data-widget-id', id);
    card.querySelector = selector => selector === '.ctx-widget-body' ? card : null;
    card.getBoundingClientRect = () => {
      const w = parseFloat(card.style.width) || 20;
      const height = parseFloat(card.style.height) || (w < 305 ? 280 : 220);
      const left = parseFloat(card.style.left) || 0;
      const top = parseFloat(card.style.top) || 0;
      return { left, top, width: w, height, right: left + w, bottom: top + height };
    };
    grid.appendChild(card);
    return card;
  });
  const api = h.sandbox.__AGContextMeter;
  api.applyCockpitLayoutForTest();
  return { grid, cards, api };
}

function pointerDown(grid, card, mode) {
  const grip = {
    closest(selector) {
      if (selector === '[data-widget-id]') return card;
      if (selector === '.ctx-widget-hdr' || selector.includes(mode === 'resize' ? 'resize-handle' : 'drag-handle')) return grip;
      return null;
    }
  };
  const y = parseFloat(card.style.top) + 20;
  grid.trigger('pointerdown', { target: grip, pointerType: 'mouse', pointerId: 1, button: 0, clientX: 120, clientY: y });
  return y;
}

test('Skyline pointerup commits the target and preserves final geometry without an observer', () => {
  const h = harness({ gestures: true });
  const { api, grid, cards: [first, second] } = mountGestureGrid(h);
  try {
    const y = pointerDown(grid, first, 'reorder');
    h.pointer('pointermove', { pointerId: 1, buttons: 1, clientX: 120, clientY: y + 8 });
    h.pointer('pointermove', { pointerId: 1, buttons: 1, clientX: 120, clientY: 430 });
    h.pointer('pointerup', { pointerId: 1, buttons: 0, clientX: 120, clientY: 430 });
    assert.equal(first.style.position, 'absolute');
    assert.ok(parseFloat(first.style.width) <= 440 && parseFloat(first.style.width) >= 72);
    assert.ok(parseFloat(first.style.top) >= 0 && parseFloat(first.style.left) >= 0);
    assert.ok(parseFloat(first.style.left) + parseFloat(first.style.width) <= 440 + 0.5);
    assert.equal(first.style.translate, '');
    assert.equal(grid.hasAttribute('data-widget-gesture'), false);
  } finally {
    api.dispose();
  }
});

test('Skyline narrow resize stays single-column and clears the live badge on each interruption', () => {
  for (const cancel of ['pointerup', 'panel', 'tab', 'blur', 'Escape', 'pointercancel', 'lostpointercapture', 'released buttons']) {
    const h = harness({ gestures: true });
    const { api, grid, cards: [first, second] } = mountGestureGrid(h);
    try {
      const y = pointerDown(grid, first, 'resize');
      h.pointer('pointermove', { pointerId: 1, buttons: 1, clientX: 15, clientY: y + 56 });
      h.flushFrames();
      assert.equal(api.getResizeBadgeNodeCountForTest(), 1, cancel);
      assert.ok(parseFloat(first.style.width) < 440 && parseFloat(first.style.width) >= 72, `自由缩放：窄栏/单列必须允许缩宽至极紧凑下限 (${cancel})`);
      if (cancel === 'panel' || cancel === 'tab') {
        const target = h.elements.get(cancel === 'panel' ? 'panel' : 'pane-ctx-session');
        target.hidden = true;
        h.notifyHidden(target);
      } else if (cancel === 'Escape') {
        h.pointer('keydown', { key: cancel });
      } else if (cancel === 'released buttons') {
        h.pointer('pointermove', { pointerId: 1, buttons: 0 });
      } else {
        h.pointer(cancel, { pointerId: 1, buttons: 0, clientX: 15, clientY: y + 56 });
      }
      h.flushFrames();
      assert.equal(api.getResizeBadgeNodeCountForTest(), 0, cancel);
      assert.equal(grid.hasAttribute('data-widget-gesture'), false, cancel);
      assert.equal(first.classList.contains('is-resizing'), false, cancel);
    } finally {
      api.dispose();
    }
  }
});

test('Skyline repacks neighbors using the natural height at the final sliver-adjusted width', () => {
  const h = harness({ gestures: true });
  const { api, grid, cards } = mountGestureGrid(h, 620);
  try {
    const first = cards[1];
    const next = cards[2];
    first.getBoundingClientRect = () => ({ width: parseFloat(first.style.width), height: first.style.width === '620px' ? 290 : 220 });
    const layout = api.getCockpitLayoutForTest();
    layout.widgets.find(widget => widget.id === 'token-breakdown').widthRatio = 0.98;
    h.lStore.setItem('ag_session_cockpit_layout_v1', JSON.stringify(layout));
    api.applyCockpitLayoutForTest();
    assert.equal(first.style.width, '620px');
    assert.equal(parseFloat(next.style.top), parseFloat(first.style.top) + 300);
    assert.equal(grid.getAttribute('data-layout-engine'), 'skyline');
  } finally {
    api.dispose();
  }
});

// =========================================================================
// 回归 #6-A：超级自由化 8 向缩放 + 自由画布 + 严格边界钳制 + 首次非空态 + 卡片自适应
// 直接在隔离 VM 加载最新源码 src/renderer/preset-board-upgrades.js + dashboard-grid.js
// =========================================================================
function createFreestyleSourceHarness(gridW = 800, initialStorage = null) {
  const upgradesSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'preset-board-upgrades.js'), 'utf8');
  const gridSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'dashboard-grid.js'), 'utf8');
  const elements = new Map();
  const winListeners = new Map();
  const storageMap = new Map();
  if (initialStorage) storageMap.set('ag_session_cockpit_layout_v1', JSON.stringify(initialStorage));

  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const listeners = new Map();
    const props = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      parentElement: null,
      hidden: false,
      isConnected: true,
      textContent: '',
      title: '',
      clientWidth: gridW,
      offsetWidth: gridW,
      offsetHeight: 200,
      scrollTop: 0,
      scrollHeight: 1200,
      clientHeight: 600,
      style: {
        display: '', position: '', left: '', top: '', width: '', height: '',
        minHeight: '', gridColumn: '', justifySelf: '', translate: '', transform: '',
        zIndex: '', pointerEvents: '', transition: '', willChange: '', userSelect: '', touchAction: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) {
          props.delete(k);
          this[k.replace(/-([a-z])/g, (_, l) => l.toUpperCase())] = '';
        },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) elements.set(String(v), node); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(...cs) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          for (const c of cs) if (c && !cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(...cs) {
          attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter(x => x && !cs.includes(x)).join(' '));
        },
        toggle(c, on) {
          const next = on === undefined ? !this.contains(c) : Boolean(on);
          if (next) this.add(c); else this.remove(c);
          return next;
        },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id' && v) elements.set(String(v), node); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        node.children = node.children.filter(c => c !== child);
        child.parentElement = node;
        const idx = ref ? node.children.indexOf(ref) : node.children.length;
        node.children.splice(idx < 0 ? node.children.length : idx, 0, child);
        return child;
      },
      replaceChildren(...items) {
        node.children = [];
        for (const it of items) node.appendChild(it);
      },
      remove() {
        if (node.parentElement) {
          node.parentElement.children = node.parentElement.children.filter(c => c !== node);
          node.parentElement = null;
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      trigger(type, ev = {}) {
        for (const fn of (listeners.get(type) || [])) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      },
      click() { node.trigger('click', { target: node }); },
      matches(sel) {
        return String(sel).split(',').map(s => s.trim()).some(part => {
          if (part.startsWith('#')) return node.id === part.slice(1);
          if (part.startsWith('.')) return node.classList.contains(part.slice(1));
          const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) return m[2] !== undefined ? node.getAttribute(m[1]) === m[2] : node.hasAttribute(m[1]);
          return false;
        });
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (root) => {
          for (const ch of root.children) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      setPointerCapture() {},
      hasPointerCapture() { return false; },
      releasePointerCapture() {},
      getBoundingClientRect() {
        const left = parseFloat(node.style.left) || 0;
        const top = parseFloat(node.style.top) || 0;
        const width = parseFloat(node.style.width) || node.clientWidth || gridW;
        const height = parseFloat(node.style.height) || node.offsetHeight || 180;
        return { left, top, width, height, right: left + width, bottom: top + height };
      }
    };
    return node;
  };

  const panel = makeEl('section'); panel.id = 'panel';
  const pane = makeEl('div'); pane.id = 'pane-ctx-session';
  const toolbar = makeEl('div'); toolbar.id = 'ctx-cockpit-toolbar';
  const track = makeEl('div'); track.id = 'ctx-cockpit-presets-track';
  const emptyState = makeEl('div'); emptyState.id = 'ctx-cockpit-empty-state'; emptyState.hidden = true;
  const grid = makeEl('div'); grid.id = 'ctx-bento-grid';
  grid.clientWidth = grid.offsetWidth = gridW;
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: grid.clientWidth, height: parseFloat(grid.style.height) || 900, right: grid.clientWidth, bottom: 900 });

  const widgetIds = ['overview-kpi', 'token-breakdown', 'timing-speed', 'trend-pulse', 'context-inspector', 'execution-trace', 'context-events', 'file-radar', 'command-audit', 'agent-collab', 'tech-drawer'];
  const cards = new Map();
  for (const id of widgetIds) {
    const card = makeEl('section');
    card.className = 'ctx-widget-card';
    card.setAttribute('data-widget-id', id);
    const hdr = makeEl('header');
    hdr.className = 'ctx-widget-hdr';
    const grip = makeEl('button');
    grip.className = 'ctx-widget-drag-handle ag-widget-drag-handle';
    hdr.appendChild(grip);
    card.appendChild(hdr);
    const body = makeEl('div');
    body.className = 'ctx-widget-body';
    card.appendChild(body);
    if (id !== 'tech-drawer') {
      const se = makeEl('div');
      se.className = 'ctx-widget-resize-handle ag-widget-resize-handle';
      card.appendChild(se);
    }
    grid.appendChild(card);
    cards.set(id, card);
  }

  const shadow = makeEl('div');
  const host = makeEl('div');
  const sandbox = {
    window: {
      innerWidth: 1440,
      innerHeight: 900,
      matchMedia: () => ({ matches: true }),
      getComputedStyle: (n) => ({ width: `${n.clientWidth || gridW}px`, columnGap: '10px' }),
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
      requestAnimationFrame: (fn) => { fn(16); return 1; },
      cancelAnimationFrame() {}
    },
    document: {
      hidden: false,
      head: makeEl('head'),
      body: makeEl('body'),
      createElement: makeEl,
      getElementById: (id) => elements.get(id) || null,
      addEventListener() {},
      removeEventListener() {}
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    el: (id) => elements.get(id) || null,
    t: (k) => k,
    state: { ctxWidthTier: 'wide', disposed: false },
    activeDisposers: new Set(),
    shadow,
    host,
    requestAnimationFrame: (fn) => { fn(16); return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    WeakMap
  };
  sandbox.globalThis = sandbox;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(upgradesSrc, sandbox);
  sandbox.window.AGPresetBoardUpgrades = sandbox.AGPresetBoardUpgrades;
  vm.runInContext(gridSrc, sandbox);
  sandbox.initSessionCockpitGrid();

  return {
    sandbox,
    grid,
    cards,
    emptyState,
    storageMap,
    winTrigger(type, ev = {}) {
      for (const fn of Array.from(winListeners.get(type) || [])) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
    }
  };
}

test('首次默认初始化加载全套模块不误显空态，主动删空全部模块才显空态并支持一键恢复', () => {
  // 1. 纯净首次打开（localStorage 为空）：加载 11 个默认模块，绝不误显空态
  const fresh = createFreestyleSourceHarness(800, null);
  const freshLayout = fresh.sandbox.getCockpitLayout();
  assert.equal(freshLayout.widgets.filter(w => w.visible).length, 11, '首次打开必须加载默认全套 11 个模块');
  assert.equal(fresh.emptyState.hidden, true, '首次打开严禁误显空态');

  // 2. 损坏/未初始化的旧快照（modules: [] 但无 emptyGroup / userClearedAll）：自动恢复默认模块不误显空态
  const stale = createFreestyleSourceHarness(800, { presetId: 'cockpit', modules: [], widgets: [] });
  assert.equal(stale.sandbox.getCockpitLayout().widgets.filter(w => w.visible).length, 11, '非显式空分组不得误判为空态');
  assert.equal(stale.emptyState.hidden, true);

  // 3. 用户主动逐个隐藏所有模块 -> 显示空态 + 一键恢复默认模块按钮，重开读回保留空态
  const visibleIds = freshLayout.widgets.filter(w => w.visible).map(w => w.id);
  for (const id of visibleIds) {
    fresh.sandbox.toggleCockpitWidgetVisibility(id, false);
  }
  const clearedLayout = fresh.sandbox.getCockpitLayout();
  assert.equal(clearedLayout.widgets.filter(w => w.visible).length, 0, '允许用户主动清空所有模块');
  assert.equal(clearedLayout.userClearedAll, true, '主动清空必须标记 userClearedAll=true');
  assert.equal(clearedLayout.emptyGroup, true);
  assert.equal(fresh.emptyState.hidden, false, '主动清空后必须显示空态引导');
  const restoreBtn = fresh.emptyState.querySelector('#btn-ctx-empty-restore-default');
  assert.ok(restoreBtn, '空态必须提供一键恢复默认模块按钮');

  // 4. 重开读回仍保留用户主动清空态
  const reopenedEmpty = createFreestyleSourceHarness(800, JSON.parse(fresh.storageMap.get('ag_session_cockpit_layout_v1')));
  assert.equal(reopenedEmpty.sandbox.getCockpitLayout().widgets.filter(w => w.visible).length, 0);
  assert.equal(reopenedEmpty.emptyState.hidden, false);

  // 5. 点击一键恢复默认模块 -> 立刻恢复全部默认模块并隐藏空态
  restoreBtn.click();
  assert.equal(fresh.sandbox.getCockpitLayout().widgets.filter(w => w.visible).length, 11, '一键恢复必须恢复全套默认模块');
  assert.equal(fresh.emptyState.hidden, true, '恢复后空态必须隐藏');
});

test('8 方向自由缩放至极紧凑 72×48、严格边界钳制、首行自由并排 5 卡、重开准确读回与自适应断点', () => {
  const h = createFreestyleSourceHarness(800);
  const ovCard = h.cards.get('overview-kpi');
  const techCard = h.cards.get('tech-drawer');

  // 1. 全部卡片（含 tech-drawer）必须具备 8 个方向句柄（n/s/e/w/ne/nw/se/sw）
  for (const card of [ovCard, techCard]) {
    const dirs = card.querySelectorAll('[data-resize-dir]').map(n => n.getAttribute('data-resize-dir')).sort();
    assert.deepEqual(dirs, ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w'], '每张卡必须具备完整 8 向缩放句柄');
  }

  // 2. 通过右下角 (se) 把 overview-kpi 极限缩小到 72×48（解除旧 176/140/260 硬锁），且不越界
  const seHandle = ovCard.querySelector('[data-resize-dir="se"]');
  h.grid.trigger('pointerdown', { target: seHandle, pointerId: 11, pointerType: 'mouse', button: 0, clientX: 800, clientY: 180 });
  h.winTrigger('pointermove', { pointerId: 11, pointerType: 'mouse', buttons: 1, clientX: -500, clientY: -500 });
  h.winTrigger('pointerup', { pointerId: 11, pointerType: 'mouse', buttons: 0, clientX: -500, clientY: -500 });
  assert.equal(parseFloat(ovCard.style.width), 72, '允许缩小到极紧凑最小宽 72px');
  assert.equal(parseFloat(ovCard.style.height), 48, '允许缩小到极紧凑最小高 48px');
  assert.equal(ovCard.getAttribute('data-card-density'), 'micro', '72×48 必须进入 micro 紧凑密度档');
  assert.equal(ovCard.getAttribute('data-card-shape'), 'micro-tile', '72×48 必须识别为 micro-tile 形态');

  // 3. 左上角 (nw) 与左/上纯边反向拉伸同步更新坐标与宽高，且严格钳制在 x >= 0, y >= 0, x + w <= 800
  const upg = h.sandbox.AGPresetBoardUpgrades;
  const nwRes = upg.resolveFreeResizeGeometry(
    { startX: 200, startY: 200, startW: 200, startH: 160, gridW: 800, gridLeft: 200, gridTop: 200, fromLeft: true, fromTop: true, resizeAxis: 'both' },
    { x: -300, y: -300 },
    { minWidth: 72, minHeight: 48, maxHeight: 1600, freePosition: true }
  );
  assert.equal(nwRes.left, 0, 'nw 往左上拉出容器时 left 严格钳制在 0');
  assert.equal(nwRes.top, 0, 'nw 往左上拉出容器时 top 严格钳制在 0');
  assert.equal(nwRes.width, 400, 'nw 反向拉伸同步增大宽并锁住右缘 400');
  assert.equal(nwRes.height, 360, 'nw 反向拉伸同步增大高并锁住底缘 360');

  // 4. 扁长条 (wide-strip) 与窄高柱 (tall-strip) 形态分类校验
  assert.equal(upg.classifyCardLayoutState(460, 72).shape, 'wide-strip');
  assert.equal(upg.classifyCardLayoutState(140, 300).shape, 'tall-strip');

  // 5. 首行自由并排 5 张模块（每张 148px 宽，间距 10px，总宽 780 <= 800）+ 重开精准读回 + 窄容器自动钳制
  const layout = h.sandbox.getCockpitLayout();
  const row1Ids = ['overview-kpi', 'token-breakdown', 'timing-speed', 'trend-pulse', 'context-inspector'];
  row1Ids.forEach((id, idx) => {
    const w = layout.widgets.find(item => item.id === id);
    const x = idx * 158;
    w.freeRect = { x, y: 0, w: 148, h: 96, xRatio: x / 800, wRatio: 148 / 800, baseW: 800 };
  });
  h.sandbox.persistCockpitLayout(layout);
  h.sandbox.applyCockpitLayoutToDom();

  for (let i = 0; i < row1Ids.length; i++) {
    const card = h.cards.get(row1Ids[i]);
    assert.equal(parseFloat(card.style.top), 0, `首行第 ${i + 1} 张卡必须精准停留在 y=0`);
    assert.equal(parseFloat(card.style.left), i * 158, `首行第 ${i + 1} 张卡 x 坐标精确无漂移`);
    assert.equal(parseFloat(card.style.width), 148);
    assert.equal(parseFloat(card.style.height), 96);
  }

  // 重开读回：完全一致
  const reopened = createFreestyleSourceHarness(800, JSON.parse(h.storageMap.get('ag_session_cockpit_layout_v1')));
  for (let i = 0; i < row1Ids.length; i++) {
    const card = reopened.cards.get(row1Ids[i]);
    assert.equal(parseFloat(card.style.top), 0);
    assert.equal(parseFloat(card.style.left), i * 158);
    assert.equal(parseFloat(card.style.width), 148);
    assert.equal(parseFloat(card.style.height), 96);
  }

  // 容器缩窄到 420px：所有卡片自动严格钳制回 [0, 420]，严禁任何一边越界
  reopened.grid.clientWidth = reopened.grid.offsetWidth = 420;
  reopened.sandbox.applyCockpitLayoutToDom();
  for (const id of row1Ids) {
    const card = reopened.cards.get(id);
    const l = parseFloat(card.style.left);
    const w = parseFloat(card.style.width);
    const topVal = parseFloat(card.style.top);
    assert.ok(l >= 0, `${id} left 不得为负`);
    assert.ok(topVal >= 0, `${id} top 不得为负`);
    assert.ok(l + w <= 420, `${id} 右缘 (${l + w}) 必须严格 <= 420`);
  }
});

test('全 8 向 Pointer Events + setPointerCapture 缩放、窄面板自由缩宽与拖拽严格边界钳制', () => {
  const h = createFreestyleSourceHarness(380);
  const card = h.cards.get('overview-kpi');
  const card2 = h.cards.get('token-breakdown');

  // 1. 窄面板 (380px < 520px) 下通过 se 柄缩成极紧凑 120×64，松手精准停留不弹回 100% 宽
  let capturedId = null;
  const seHandle = card.querySelector('[data-resize-dir="se"]');
  seHandle.setPointerCapture = (pid) => { capturedId = pid; };
  const initRect = card.getBoundingClientRect();
  h.grid.trigger('pointerdown', { target: seHandle, pointerId: 21, pointerType: 'mouse', button: 0, clientX: initRect.width, clientY: initRect.height });
  assert.equal(capturedId, 21, '缩放起点必须调用 setPointerCapture');
  h.winTrigger('pointermove', { pointerId: 21, pointerType: 'mouse', buttons: 1, clientX: 120, clientY: 64 });
  h.winTrigger('pointerup', { pointerId: 21, pointerType: 'mouse', buttons: 0, clientX: 120, clientY: 64 });
  assert.equal(parseFloat(card.style.width), 120, '窄面板自由缩放宽 120px 必须精准停留');
  assert.equal(parseFloat(card.style.height), 64, '窄面板自由缩放高 64px 必须精准停留');

  // 2. 通过 w/n/e/s/nw/ne/sw/se 全部 8 个方向句柄均能驱动缩放且严格不越出 [0, 380] 与 y >= 0
  const layout = h.sandbox.getCockpitLayout();
  const wCfg = layout.widgets.find(w => w.id === 'overview-kpi');
  wCfg.freeRect = { x: 100, y: 80, w: 160, h: 100, xRatio: 100 / 380, wRatio: 160 / 380, baseW: 380 };
  h.sandbox.persistCockpitLayout(layout);
  h.sandbox.applyCockpitLayoutToDom();

  const dirCases = [
    { dir: 'w', startX: 100, startY: 130, endX: -200, endY: 130 },
    { dir: 'n', startX: 180, startY: 80, endX: 180, endY: -200 },
    { dir: 'e', startX: 260, startY: 130, endX: 900, endY: 130 },
    { dir: 's', startX: 180, startY: 180, endX: 180, endY: 260 },
    { dir: 'nw', startX: 100, startY: 80, endX: -120, endY: -120 },
    { dir: 'ne', startX: 260, startY: 80, endX: 700, endY: -120 },
    { dir: 'sw', startX: 100, startY: 180, endX: -120, endY: 240 },
    { dir: 'se', startX: 260, startY: 180, endX: 700, endY: 240 }
  ];
  let pid = 30;
  for (const tc of dirCases) {
    const handle = card.querySelector(`[data-resize-dir="${tc.dir}"]`);
    assert.ok(handle, `句柄 ${tc.dir} 必须存在`);
    pid += 1;
    h.grid.trigger('pointerdown', { target: handle, pointerId: pid, pointerType: 'mouse', button: 0, clientX: tc.startX, clientY: tc.startY });
    h.winTrigger('pointermove', { pointerId: pid, pointerType: 'mouse', buttons: 1, clientX: tc.endX, clientY: tc.endY });
    h.winTrigger('pointerup', { pointerId: pid, pointerType: 'mouse', buttons: 0, clientX: tc.endX, clientY: tc.endY });
    const l = parseFloat(card.style.left);
    const t = parseFloat(card.style.top);
    const w = parseFloat(card.style.width);
    const ht = parseFloat(card.style.height);
    assert.ok(l >= 0, `${tc.dir} 缩放后 left >= 0 (got ${l})`);
    assert.ok(t >= 0, `${tc.dir} 缩放后 top >= 0 (got ${t})`);
    assert.ok(l + w <= 380, `${tc.dir} 缩放后 right <= 380 (got ${l + w})`);
    assert.ok(w >= 72 && ht >= 48, `${tc.dir} 缩放后满足最小紧凑尺寸 (got ${w}x${ht})`);
  }

  // 3. 自由拖拽越界钳制：把卡片拖出左上 (-400, -300) 与右下 (+1200, 120)，四边严格停留在 [0, 380] 与 y >= 0
  const dragHandle = card2.querySelector('.ag-widget-drag-handle');
  assert.ok(dragHandle, '卡片必须包含拖拽手柄');
  h.grid.trigger('pointerdown', { target: dragHandle, pointerId: 91, pointerType: 'mouse', button: 0, clientX: 20, clientY: 200 });
  h.winTrigger('pointermove', { pointerId: 91, pointerType: 'mouse', buttons: 1, clientX: 10, clientY: 190 });
  h.winTrigger('pointermove', { pointerId: 91, pointerType: 'mouse', buttons: 1, clientX: -400, clientY: -300 });
  h.winTrigger('pointerup', { pointerId: 91, pointerType: 'mouse', buttons: 0, clientX: -400, clientY: -300 });
  assert.equal(parseFloat(card2.style.left), 0, '拖出左界必须严格钳制在 x=0');
  assert.equal(parseFloat(card2.style.top), 0, '拖出上界必须严格钳制在 y=0');
  assert.ok(parseFloat(card2.style.left) + parseFloat(card2.style.width) <= 380, '拖出左界后右缘必须 <= 380');

  // 再把紧凑卡往右拖出容器 (+1200, 120)，右缘必须严格 <= 380
  const card1Handle = card.querySelector('.ag-widget-drag-handle');
  h.grid.trigger('pointerdown', { target: card1Handle, pointerId: 92, pointerType: 'mouse', button: 0, clientX: 20, clientY: 20 });
  h.winTrigger('pointermove', { pointerId: 92, pointerType: 'mouse', buttons: 1, clientX: 30, clientY: 24 });
  h.winTrigger('pointermove', { pointerId: 92, pointerType: 'mouse', buttons: 1, clientX: 1200, clientY: 120 });
  h.winTrigger('pointerup', { pointerId: 92, pointerType: 'mouse', buttons: 0, clientX: 1200, clientY: 120 });
  const r1Left = parseFloat(card.style.left);
  const r1W = parseFloat(card.style.width);
  assert.ok(r1Left >= 0 && r1Left + r1W <= 380, `拖出右界必须严格钳制在 [0, 380]，实际 left=${r1Left}, w=${r1W}`);
});

test('布局卡片碰撞让位：拉高上方卡片时按需推开下方卡片并保留间距，连续推开多张，双栏不相关卡片不动', () => {
  const api = harness().sandbox.__AGContextMeter;
  const gap = 10;
  const noOverlap = (rs) => {
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      const xo = a.x < b.x + b.w && b.x < a.x + a.w;
      const yo = a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
      if (xo && yo) return `${a.id}×${b.id}`;
    }
    return null;
  };
  // 双栏：A(左上) 被拉高到压住 B(左下)；B 下面还有通栏 D；右栏 C 与 A/B 横向不重叠
  const rects = [
    { id: 'A', x: 0, y: 0, w: 300, h: 500 },
    { id: 'B', x: 0, y: 230, w: 300, h: 200 },
    { id: 'C', x: 310, y: 0, w: 290, h: 300 },
    { id: 'D', x: 0, y: 440, w: 600, h: 150 }
  ];
  const out = api.resolveCockpitRectCollisionsForTest(rects, { pinnedIds: ['A'], gap });
  const byId = Object.fromEntries(out.map(r => [r.id, r]));
  assert.equal(byId.A.y, 0, '正在缩放的卡片保持原位');
  assert.equal(byId.B.y, 510, '被压住的卡片推到 A 下方并保留 10px 间距');
  assert.equal(byId.C.y, 0, '右栏横向不重叠的卡片留在原位');
  assert.equal(byId.D.y, 720, '连续碰撞逐级传递：D 跟着 B 下移');
  assert.equal(noOverlap(out), null);
  // 没有碰撞时不移动任何卡片
  const calm = api.resolveCockpitRectCollisionsForTest([
    { id: 'A', x: 0, y: 0, w: 300, h: 200 },
    { id: 'B', x: 0, y: 210, w: 300, h: 200 }
  ], { pinnedIds: ['A'], gap });
  assert.deepEqual(calm.map(r => r.y), [0, 210]);
  // 旧预设已有重叠（无固定卡片）：按纵坐标顺序修正，结果无相交
  const legacy = api.resolveCockpitRectCollisionsForTest([
    { id: 'P', x: 0, y: 0, w: 600, h: 300 },
    { id: 'Q', x: 100, y: 120, w: 400, h: 200 },
    { id: 'R', x: 0, y: 200, w: 200, h: 100 }
  ], { gap });
  assert.equal(noOverlap(legacy), null);
  assert.equal(legacy[0].y, 0);
  // 输入不被修改
  assert.equal(rects[1].y, 230);
});

test('卡片缩放接轨链：只收紧贴在活动卡片下方（间距内）的同列卡片，逐级传递；留有间隔或其他列的卡片不在链内', () => {
  const api = harness().sandbox.__AGContextMeter;
  const chain = api.resolveCockpitAttachedChainForTest(
    { x: 0, y: 0, w: 300, h: 200 },
    [
      { id: 'B', x: 0, y: 210, w: 300, h: 100 },   // 紧贴 A
      { id: 'C', x: 0, y: 320, w: 600, h: 100 },   // 紧贴 B（通栏）
      { id: 'D', x: 310, y: 0, w: 290, h: 300 },   // 右栏，不在 A 下方
      { id: 'E', x: 0, y: 480, w: 300, h: 100 }    // 与 C 之间留了 60px，用户刻意的间隔
    ],
    10
  );
  assert.deepEqual(Array.from(chain).sort(), ['B', 'C']);
});

test('卡片缩放规则：内容高度封顶、紧贴卡片链随底边双向位移、只把活动卡片高度落盘', () => {
  assert.match(GRID_SOURCE, /drag\.contentMaxH = measureCockpitCardContentHeight\(drag\.card, width\);/);
  assert.match(GRID_SOURCE, /if \(drag\.contentMaxH > 0 && height > capH\)/);
  assert.match(GRID_SOURCE, /chainDelta = \(activeRect\.y \+ activeRect\.h\) - \(drag\.gridTop \+ drag\.startH\);/);
  assert.match(GRID_SOURCE, /y: drag\.attachedChain\?\.has\(b\.id\) \? Math\.max\(0, b\.y \+ chainDelta\) : b\.y,/);
  // 兄弟卡片落盘用自然高度，不写入同行等高的 min-height 结果
  assert.match(GRID_SOURCE, /const naturalH = Number\(node\.__agLastNaturalH\);/);
});

test('布局卡片碰撞接线：缩放与拖动预览实时让位，松手写回被推开卡片，排布阶段只在无手势时修正旧重叠', () => {
  assert.match(GRID_SOURCE, /previewGestureCollisions\(drag, \{ x: anchorLeft, y: anchorTop, w: width, h: height \}\);/);
  assert.match(GRID_SOURCE, /previewGestureCollisions\(activeDrag, \{ x: clampedPos\.x, y: clampedPos\.y, w: activeDrag\.cardW, h: activeDrag\.cardH \}\);/);
  assert.match(GRID_SOURCE, /commitGesturePushes\(layout, resizeDragSnap, gridW\);/);
  assert.match(GRID_SOURCE, /commitGesturePushes\(layout, activeDrag, safeGridW\);/);
  assert.match(GRID_SOURCE, /const gestureActive = Boolean\(grid\.getAttribute\?\.\('data-widget-gesture'\)\);/);
  assert.match(GRID_SOURCE, /clearGesturePushPreview\(drag\);/);
});

test('默认侧栏宽栏编排：Token｜耗时同行；当前上下文+时间线左列叠放、浏览器右列跨两张并底边对齐；事件｜文件同行；命令与 Swarm 通栏', () => {
  const api = harness().sandbox.__AGContextMeter;
  const ids = ['token-breakdown', 'timing-speed', 'overview-kpi', 'trend-pulse', 'context-inspector', 'context-events', 'file-radar', 'command-audit', 'agent-collab'];
  const hs = [200, 240, 300, 260, 400, 180, 220, 350, 300];
  const out = Array.from(api.packSidebarDefaultBoxesForTest(hs.map(h => ({ w: 300, h })), ids, 810, 10));
  const by = Object.fromEntries(ids.map((id, i) => [id, out[i]]));
  assert.equal(by['token-breakdown'].x, 0);
  assert.equal(by['timing-speed'].x, 410);
  assert.equal(by['token-breakdown'].y, by['timing-speed'].y);
  assert.equal(by['token-breakdown'].rowHeight, 240, '同行行底对齐');
  // 第二段：左列叠放，右列浏览器顶边与当前上下文对齐
  assert.equal(by['overview-kpi'].y, 250);
  assert.equal(by['overview-kpi'].x, 0);
  assert.equal(by['trend-pulse'].x, 0);
  assert.equal(by['trend-pulse'].y, 250 + 300 + 10);
  assert.equal(by['context-inspector'].x, 410);
  assert.equal(by['context-inspector'].y, 250);
  // 左列 300+10+260=570 > 右列 400：浏览器拉到与时间线同一底边
  assert.equal(by['context-inspector'].y + by['context-inspector'].rowHeight, by['trend-pulse'].y + by['trend-pulse'].rowHeight);
  // 第三行
  assert.equal(by['context-events'].y, 250 + 570 + 10);
  assert.equal(by['file-radar'].x, 410);
  assert.equal(by['file-radar'].y, by['context-events'].y);
  // 通栏
  assert.equal(by['command-audit'].x, 0);
  assert.equal(by['command-audit'].w, 810);
  assert.ok(by['agent-collab'].y > by['command-audit'].y);
  // 任意两张卡片矩形（含拉伸后的行高）不相交
  const rects = ids.map(id => ({ id, x: by[id].x, y: by[id].y, w: by[id].w, h: by[id].rowHeight }));
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id}×${b.id}`);
  }
});

test('默认布局窄栏单列 -> 宽栏 DSH 两列 -> 窄栏回单列，且有 activeCustomId 时不误入默认重排', () => {
  assert.match(GRID_SOURCE, /function isSidebarDefaultArrangement\(items\)\s*\{[\s\S]{0,220}layout\.activeCustomId\) return false;/);
  assert.match(GRID_SOURCE, /panelRootEl\.setAttribute\?\.\('data-sidebar-responsive-default',\s*'true'\)/);
  assert.ok(GRID_SOURCE.includes('const widthCss = `${place.w}px`;'));
  assert.ok(GRID_SOURCE.includes('if (item.card.style.width !== widthCss) item.card.style.width = widthCss;'));
  assert.match(STYLES_SOURCE, /#panel\[data-aux-tier\]\[data-sidebar-responsive-default="true"\]\s+\.ctx-widget-card\[data-widget-id\]:not\(\[hidden\]\)/);
  // 验证窄栏 (<520) -> 宽栏 (760) -> 窄栏 (380) 默认布局卡片坐标完整回退
  const api = harness().sandbox.__AGContextMeter;
  const ids = ['token-breakdown', 'timing-speed', 'overview-kpi', 'trend-pulse', 'context-inspector', 'context-events', 'file-radar', 'command-audit', 'agent-collab'];
  const hs = [180, 180, 220, 200, 320, 160, 160, 240, 200];
  const narrowOut = Array.from(api.packSkylineBoxesForTest(hs.map(h => ({ w: 380, h })), 380, 10));
  assert.ok(narrowOut.every((b) => b.x === 0 && b.w === 380), '380px 窄栏全部单列 100% 宽');
  const wideOut = Array.from(api.packSidebarDefaultBoxesForTest(hs.map(h => ({ w: 375, h })), ids, 760, 10));
  assert.equal(wideOut[0].x, 0);
  assert.ok(wideOut[1].x > 370, '760px 宽栏首行右卡片处于第二列');
  const backNarrowOut = Array.from(api.packSkylineBoxesForTest(hs.map(h => ({ w: 380, h })), 380, 10));
  assert.ok(backNarrowOut.every((b) => b.x === 0 && b.w === 380), '缩窄回 380px 应无缝退回单列');
});

test('窄栏 CSS 特异性回归：默认响应式侧栏在 narrow/medium 下通过更高特异性不隐藏默认模块', () => {
  assert.match(
    STYLES_SOURCE,
    /#panel\[data-aux-tier\]\[data-sidebar-responsive-default="true"\]\s+\.ctx-aux-more-bar\s*\{\s*display:\s*none\s*!important;\s*\}/
  );
  assert.match(
    STYLES_SOURCE,
    /#panel\[data-aux-tier\]\[data-sidebar-responsive-default="true"\]\s+\.ctx-widget-card\[data-widget-id\]:not\(\[hidden\]\):not\(\[data-hidden="true"\]\)\s*\{\s*display:\s*flex\s*!important;\s*\}/
  );
});

test('一键吸附（竖向重力压缩）：严格保持 x/w/h 不变、竖向相邻间距等于 gap、撤销逐项还原且不自动覆写预设', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    // 1. 纯算法测试：保持 x/w/h 不变，按 (y, x) 竖向重力压缩，任意上下相邻卡间距严格等于 gap (10px)
    const scattered = [
      { id: 'c1', x: 0, y: 120, w: 300, h: 200 },
      { id: 'c2', x: 310, y: 80, w: 300, h: 150 },
      { id: 'c3', x: 0, y: 980, w: 300, h: 180 },
      { id: 'c4', x: 310, y: 1600, w: 300, h: 220 },
      { id: 'c5', x: 0, y: 4200, w: 610, h: 120 }
    ];
    const snapped = Array.from(api.snapUpFreestyleRectsForTest(scattered, { gap: 10 }));
    const byId = Object.fromEntries(snapped.map(r => [r.id, r]));

    // 校验所有卡的 x/w/h 逐项一致
    for (const orig of scattered) {
      const cur = byId[orig.id];
      assert.equal(cur.x, orig.x, `${orig.id} 的 x 必须不变`);
      assert.equal(cur.w, orig.w, `${orig.id} 的 w 必须不变`);
      assert.equal(cur.h, orig.h, `${orig.id} 的 h 必须不变`);
    }
    // 校验竖向位置与相邻间距严格等于 gap = 10
    assert.equal(byId.c1.y, 0);
    assert.equal(byId.c2.y, 0);
    assert.equal(byId.c3.y, 200 + 10, 'c3 必须紧贴 c1 下方 10px');
    assert.equal(byId.c4.y, 150 + 10, 'c4 必须紧贴 c2 下方 10px');
    // c5 跨两列，必须落于 max(c3.bottom=390, c4.bottom=380) + 10 = 400
    assert.equal(byId.c5.y, 390 + 10, 'c5 跨两列必须紧贴左右最高底边下方 10px');

    // 2. 端到端布局吸附 + 标记未保存 + 撤销逐项还原
    const savedPresetWidgets = [
      { id: 'overview-kpi', span: 6, height: 'standard', visible: true, freeRect: { x: 0, y: 100, w: 300, h: 200, xRatio: 0, wRatio: 0.48, baseW: 620 } },
      { id: 'timing-speed', span: 6, height: 'standard', visible: true, freeRect: { x: 310, y: 350, w: 300, h: 180, xRatio: 0.5, wRatio: 0.48, baseW: 620 } },
      { id: 'trend-pulse', span: 6, height: 'standard', visible: true, freeRect: { x: 0, y: 1500, w: 300, h: 240, xRatio: 0, wRatio: 0.48, baseW: 620 } },
      { id: 'tech-drawer', span: 12, height: 'compact', visible: false, freeRect: { x: 0, y: 9800, w: 620, h: 68, xRatio: 0, wRatio: 1, baseW: 620 } }
    ];
    const seedLayout = {
      version: 1,
      presetId: 'cockpit',
      activeCustomId: 'custom-snap-test',
      customPresets: [{ id: 'custom-snap-test', name: '测试分组', presetId: 'cockpit', widgets: JSON.parse(JSON.stringify(savedPresetWidgets)) }],
      widgets: JSON.parse(JSON.stringify(savedPresetWidgets))
    };
    h.lStore.setItem('ag_session_cockpit_layout_v1', JSON.stringify(seedLayout));
    // 准备真实卡片子节点与容器宽度
    const grid = h.elements.get('ctx-bento-grid');
    grid.clientWidth = 620;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 620, height: 800, right: 620, bottom: 800 });
    for (const w of seedLayout.widgets) {
      const card = h.element();
      card.setAttribute('data-widget-id', w.id);
      grid.appendChild(card);
    }
    api.normalizeCockpitLayoutForTest(seedLayout);
    // 重新触发载入到内存布局（通过 applyCockpitPreset 切入自定义预设）
    const snapBeforeMap = Object.fromEntries(savedPresetWidgets.map(w => [w.id, { ...w.freeRect }]));
    // 直接通过 click 触发切入 custom-snap-test，确保 sessionCockpitLayout 同步
    const layoutBefore = api.getCockpitLayoutForTest();
    layoutBefore.activeCustomId = 'custom-snap-test';
    layoutBefore.customPresets = JSON.parse(JSON.stringify(seedLayout.customPresets));
    for (const w of layoutBefore.widgets) {
      const matched = savedPresetWidgets.find(sw => sw.id === w.id);
      if (matched) {
        w.visible = matched.visible;
        w.freeRect = { ...matched.freeRect };
      } else {
        w.visible = false;
        delete w.freeRect;
      }
    }
    api.applyCockpitLayoutForTest();

    // 验证任务 1：隐藏的 tech-drawer (y=9800) 不得撑高画布，画布高度 = maxVisibleBottom(1500+240=1740) + gap(10) = 1750
    assert.equal(grid.getAttribute('data-layout-height'), '1750', '隐藏卡不得撑高画布，画布高度应为最大可见底边 + 1 个 gap');

    // 执行一键吸附
    const res = api.snapUpCockpitLayoutForTest({ silentToast: true });
    assert.equal(res.ok, true);
    assert.equal(res.changed, true);
    assert.equal(api.isCockpitLayoutUnsavedForTest(), true, '吸附后应标记为未保存');

    const afterLayout = api.getCockpitLayoutForTest();
    const afterById = Object.fromEntries(afterLayout.widgets.map(w => [w.id, w]));
    assert.equal(afterById['overview-kpi'].freeRect.y, 0);
    assert.equal(afterById['overview-kpi'].freeRect.x, snapBeforeMap['overview-kpi'].x);
    assert.equal(afterById['overview-kpi'].freeRect.w, snapBeforeMap['overview-kpi'].w);
    assert.equal(afterById['overview-kpi'].freeRect.h, snapBeforeMap['overview-kpi'].h);
    assert.equal(afterById['timing-speed'].freeRect.y, 0);
    assert.equal(afterById['trend-pulse'].freeRect.y, 210, 'trend-pulse 竖向间距必须严格等于 10px');
    // 校验预设尚未被自动覆写
    const storedPreset = afterLayout.customPresets.find(p => p.id === 'custom-snap-test');
    const storedTrend = storedPreset.widgets.find(w => w.id === 'trend-pulse');
    assert.equal(storedTrend.freeRect.y, 1500, '未点保存/覆盖保存前不得写进预设');
    // 吸附后画布高度 = max(210+240=450, 0+180=180) + 10 = 460
    assert.equal(grid.getAttribute('data-layout-height'), '460');

    // 执行撤销：所有 freeRect 逐项恢复一致
    const undoRes = api.undoSnapUpCockpitLayoutForTest({ silentToast: true });
    assert.equal(undoRes.ok, true);
    const restored = api.getCockpitLayoutForTest();
    for (const id of Object.keys(snapBeforeMap)) {
      const w = restored.widgets.find(x => x.id === id);
      assert.deepEqual(JSON.parse(JSON.stringify(w.freeRect)), snapBeforeMap[id], `撤销后 ${id} 的 freeRect 必须与吸附前逐项一致`);
    }
  } finally {
    api.dispose();
  }
});

test('隐藏卡片重新显示时若旧 y 大于当前可见卡最大底边，应放到 maxBottom + gap 且保持 x/w/h 不变', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    const grid = h.elements.get('ctx-bento-grid');
    grid.clientWidth = 827;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 827, height: 900, right: 827, bottom: 900 });

    const seed = [
      { id: 'overview-kpi', visible: true, freeRect: { x: 0, y: 0, w: 400, h: 786, xRatio: 0, wRatio: 0.48, baseW: 827 } },
      { id: 'context-inspector', visible: true, freeRect: { x: 410, y: 1282, w: 417, h: 830, xRatio: 0.495, wRatio: 0.504, baseW: 827 } },
      { id: 'context-events', visible: false, freeRect: { x: 418, y: 1901, w: 409, h: 1600, xRatio: 0.5054, wRatio: 0.4946, baseW: 827 } },
      { id: 'file-radar', visible: false, freeRect: { x: 0, y: 4690, w: 408, h: 1600, xRatio: 0, wRatio: 0.4933, baseW: 827 } },
      { id: 'tech-drawer', visible: false, freeRect: { x: 0, y: 19726, w: 827, h: 68, xRatio: 0, wRatio: 1, baseW: 827 } }
    ];
    for (const s of seed) {
      const card = h.element();
      card.setAttribute('data-widget-id', s.id);
      grid.appendChild(card);
    }

    const layout = api.getCockpitLayoutForTest();
    layout.activeCustomId = 'reappear-test-group';
    for (const w of layout.widgets) {
      const m = seed.find(s => s.id === w.id);
      if (m) {
        w.visible = m.visible;
        w.freeRect = { ...m.freeRect };
      } else {
        w.visible = false;
        delete w.freeRect;
      }
    }

    // 第 1 次布局：仅 overview-kpi (底 786) 与 context-inspector (底 2112) 可见，画布高 = 2122
    api.applyCockpitLayoutForTest();
    assert.equal(grid.getAttribute('data-layout-height'), '2122');

    // 模拟面板拉宽或重新勾选，3 张隐藏卡同时重新显示
    for (const id of ['context-events', 'file-radar', 'tech-drawer']) {
      const w = layout.widgets.find(x => x.id === id);
      w.visible = true;
    }
    api.applyCockpitLayoutForTest();

    const byId = Object.fromEntries(layout.widgets.map(w => [w.id, w]));
    // context-events 旧 y=1901 <= 2112，不大于当前最大底边，保持 1901；放完后 runningMaxBottom = max(2112, 1901+1600) = 3501
    assert.equal(byId['context-events'].freeRect.y, 1901);
    assert.equal(byId['context-events'].freeRect.x, 418);
    assert.equal(byId['context-events'].freeRect.w, 409);
    assert.equal(byId['context-events'].freeRect.h, 1600);

    // file-radar 旧 y=4690 > 3501，应放到 3501 + 10 = 3511，x/w/h 保持不变
    assert.equal(byId['file-radar'].freeRect.y, 3511);
    assert.equal(byId['file-radar'].freeRect.x, 0);
    assert.equal(byId['file-radar'].freeRect.w, 408);
    assert.equal(byId['file-radar'].freeRect.h, 1600);

    // tech-drawer 旧 y=19726 > 3511+1600=5111，应放到 5111 + 10 = 5121，x/w/h 保持不变
    assert.equal(byId['tech-drawer'].freeRect.y, 5121);
    assert.equal(byId['tech-drawer'].freeRect.x, 0);
    assert.equal(byId['tech-drawer'].freeRect.w, 827);
    assert.equal(byId['tech-drawer'].freeRect.h, 68);

    // 画布高度紧贴 5121 + 68 + 10 = 5199，彻底消除 19794 大空白
    assert.equal(grid.getAttribute('data-layout-height'), '5199');
  } finally {
    api.dispose();
  }
});

test('resolveLatestSessionCallRecord 在对象原地修改 tps/streamingTps/outputTokens 后必须立即失效并返回最新值', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  try {
    h.finishScan();
    await h.flush();

    const liveRec = {
      callId: 'call-inplace-mutate-1',
      stepIndex: 1,
      timestamp: Date.now(),
      status: 'streaming',
      model: 'gemini-4-neon:high',
      inputTokens: 1000,
      outputTokens: 120,
      totalTokens: 1120,
      durationSec: 2.0,
      streamingSec: 1.5,
      tps: 60.0,
      streamingTps: 80.0
    };
    api.setSessionCallsForTest([liveRec], { route: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', replace: true });
    const first = api.resolveLatestSessionCallRecordForTest();
    assert.equal(first.outputTokens, 120);
    assert.equal(first.tps, 60.0);
    assert.equal(first.streamingTps, 80.0);

    // 原地修改同一引用对象的 tps、streamingTps 与 outputTokens（模拟 meter-collector.js:9427-9430 原地写回场景）
    liveRec.outputTokens = 450;
    liveRec.totalTokens = 1450;
    liveRec.tps = 92.4;
    liveRec.streamingTps = 128.6;
    liveRec.status = 'final';

    const second = api.resolveLatestSessionCallRecordForTest();
    assert.equal(second.outputTokens, 450, '原地修改 outputTokens 后缓存必须立即失效');
    assert.equal(second.tps, 92.4, '原地修改 tps 后缓存必须立即失效');
    assert.equal(second.streamingTps, 128.6, '原地修改 streamingTps 后缓存必须立即失效');
    assert.equal(second.status, 'final');
  } finally {
    api.dispose();
  }
});

test('侧栏宽度自动重排回归：已有旧自定义布局(span=12,wr=1)、宽/窄一键吸附自由画布与 600±14px 滞回均正常单双列切换', () => {
  // 1. 复现用户旧自定义分组（如 “新分组 1”）：前 5 张可并排卡被旧配置锁成 span=12, widthRatio=1
  const legacyCustom = {
    version: 1,
    presetId: 'cockpit',
    activeCustomId: 'custom-legacy-group-1',
    customPresets: [{ id: 'custom-legacy-group-1', name: '新分组 1', presetId: 'cockpit', widgets: [] }],
    widgets: [
      { id: 'timing-speed', visible: true, span: 12, widthRatio: 1, height: 'standard' },
      { id: 'token-breakdown', visible: true, span: 12, widthRatio: 1, height: 'standard' },
      { id: 'overview-kpi', visible: true, span: 12, widthRatio: 1, height: 'standard' },
      { id: 'trend-pulse', visible: true, span: 12, widthRatio: 1, height: 'standard' },
      { id: 'context-inspector', visible: true, span: 12, widthRatio: 1, height: 'standard' },
      { id: 'context-events', visible: true, span: 6, height: 'standard' },
      { id: 'file-radar', visible: true, span: 6, widthRatio: 0.4885, height: 'standard' },
      { id: 'agent-collab', visible: true, span: 12, height: 'standard' },
      { id: 'command-audit', visible: true, span: 12, height: 'standard' }
    ]
  };
  const h1 = createFreestyleSourceHarness(420, legacyCustom);
  const c = (h, id) => ({
    x: parseFloat(h.cards.get(id).style.left),
    y: parseFloat(h.cards.get(id).style.top),
    w: parseFloat(h.cards.get(id).style.width)
  });

  // 窄栏 420px：全部单列满宽
  for (const id of ['timing-speed', 'token-breakdown', 'overview-kpi', 'context-events', 'file-radar']) {
    assert.equal(c(h1, id).x, 0, `420px 下 ${id} 必须位于单列 x=0`);
    assert.equal(c(h1, id).w, 420, `420px 下 ${id} 必须单列满宽 420px`);
  }

  // 拖宽到 608px（未超过滞回上沿 614px）：保持单列不抖动
  h1.grid.clientWidth = h1.grid.offsetWidth = 608;
  h1.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h1, 'token-breakdown').x, 0, '从单列拖到 608px (<614px) 必须受滞回保护保持单列');

  // 拖宽跨过 614px 到 740px：自动两列并排并保持用户顺序（timing-speed 左、token-breakdown 右；overview+trend 叠左、inspector 跨右；agent-collab 通栏）
  h1.grid.clientWidth = h1.grid.offsetWidth = 740;
  h1.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h1, 'timing-speed').x, 0);
  assert.ok(c(h1, 'token-breakdown').x > 360, '740px 下 token-breakdown 必须与 timing-speed 同行并排在右列');
  assert.equal(c(h1, 'timing-speed').y, c(h1, 'token-breakdown').y);
  assert.equal(c(h1, 'overview-kpi').x, 0);
  assert.equal(c(h1, 'trend-pulse').x, 0);
  assert.ok(c(h1, 'context-inspector').x > 360, 'context-inspector 必须与 overview+trend 并排在右列');
  assert.equal(c(h1, 'context-inspector').y, c(h1, 'overview-kpi').y);
  assert.equal(c(h1, 'agent-collab').w, 740, 'Swarm 卡必须跨列通栏');
  assert.equal(c(h1, 'command-audit').w, 740, '命令执行卡必须跨列通栏');

  // 拖窄到 592px（未低于滞回下沿 586px）：保持双列不来回跳
  h1.grid.clientWidth = h1.grid.offsetWidth = 592;
  h1.sandbox.applyCockpitLayoutToDom();
  assert.ok(c(h1, 'token-breakdown').x > 280, '从双列缩到 592px (>586px) 必须受滞回保护保持双列');

  // 拖窄过 586px 到 420px：恢复单列
  h1.grid.clientWidth = h1.grid.offsetWidth = 420;
  h1.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h1, 'token-breakdown').x, 0, '拖窄到 420px 必须恢复单列');
  assert.equal(c(h1, 'token-breakdown').w, 420);

  // 2. 宽栏一键吸附后的自由布局（baseW=760）：拖窄到 420px 自动收单列且不破坏 freeRect，拖宽回 760px 无损还原
  const wideSnapped = {
    version: 1,
    presetId: 'cockpit',
    activeCustomId: 'custom-wide-snap',
    widgets: [
      { id: 'token-breakdown', visible: true, span: 6, height: 'standard', freeRect: { x: 0, y: 0, w: 375, h: 180, xRatio: 0, wRatio: 0.4934, baseW: 760 } },
      { id: 'timing-speed', visible: true, span: 6, height: 'standard', freeRect: { x: 385, y: 0, w: 375, h: 180, xRatio: 0.5066, wRatio: 0.4934, baseW: 760 } },
      { id: 'command-audit', visible: true, span: 12, height: 'standard', freeRect: { x: 0, y: 190, w: 760, h: 200, xRatio: 0, wRatio: 1, baseW: 760 } }
    ]
  };
  const h2 = createFreestyleSourceHarness(760, wideSnapped);
  assert.equal(c(h2, 'timing-speed').x, 385);
  h2.grid.clientWidth = h2.grid.offsetWidth = 420;
  h2.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h2, 'token-breakdown').x, 0);
  assert.equal(c(h2, 'token-breakdown').w, 420, '宽栏吸附布局拖窄必须收敛单列满宽');
  assert.equal(c(h2, 'timing-speed').x, 0);
  assert.equal(c(h2, 'timing-speed').w, 420);
  // 拖回 760px 必须无损还原自由坐标
  h2.grid.clientWidth = h2.grid.offsetWidth = 760;
  h2.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h2, 'timing-speed').x, 385, '拖宽回 760px 必须无损恢复一键吸附后的原双列坐标');
  assert.equal(c(h2, 'timing-speed').w, 375);

  // 3. 窄栏一键吸附后的全宽自由布局（baseW=380, wRatio=1）：拖宽到 760px 自动并排且宽卡跨列，拖窄恢复单列
  const narrowSnapped = {
    version: 1,
    presetId: 'cockpit',
    activeCustomId: 'custom-narrow-snap',
    widgets: [
      { id: 'token-breakdown', visible: true, span: 12, height: 'standard', freeRect: { x: 0, y: 0, w: 380, h: 180, xRatio: 0, wRatio: 1, baseW: 380 } },
      { id: 'timing-speed', visible: true, span: 12, height: 'standard', freeRect: { x: 0, y: 190, w: 380, h: 180, xRatio: 0, wRatio: 1, baseW: 380 } },
      { id: 'command-audit', visible: true, span: 12, height: 'standard', freeRect: { x: 0, y: 380, w: 380, h: 200, xRatio: 0, wRatio: 1, baseW: 380 } }
    ]
  };
  const h3 = createFreestyleSourceHarness(380, narrowSnapped);
  assert.equal(c(h3, 'timing-speed').x, 0);
  h3.grid.clientWidth = h3.grid.offsetWidth = 760;
  h3.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h3, 'token-breakdown').x, 0);
  assert.ok(c(h3, 'timing-speed').x > 370, '窄栏全宽吸附布局拖宽到 760px 必须自动并排');
  assert.equal(c(h3, 'command-audit').w, 760, 'command-audit 拖宽后保持跨列通栏');
  h3.grid.clientWidth = h3.grid.offsetWidth = 380;
  h3.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h3, 'timing-speed').x, 0, '再次拖窄回 380px 恢复单列');
  assert.equal(c(h3, 'timing-speed').w, 380);

  // 4. 窄栏保存的混合手调宽度自由布局（对应实机「新分组 2」：baseW=544，含 context-events wRatio=0.5625、file-radar wRatio=0.5643）
  //    窄栏 (382px) 单列可读；拖宽 (802px) 可并排卡实际并排、通栏卡保持通栏可读；拖回窄栏 (382px) 恢复单列；
  //    全程 0 重叠，且保存配置中的顺序、手调尺寸与 freeRect 逐字节不变。
  const mixedNarrowSaved = {
    version: 1,
    presetId: 'cockpit',
    activeCustomId: 'custom-mixed-narrow-group2',
    layoutMode: 'freestyle',
    widgets: [
      { id: 'timing-speed', visible: true, span: 6, height: 'standard', customHeightPx: 355, heightPx: 355, freeRect: { x: 0, y: 819, w: 544, h: 355, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'token-breakdown', visible: true, span: 6, height: 'standard', customHeightPx: 222, heightPx: 222, freeRect: { x: 0, y: 587, w: 544, h: 222, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'overview-kpi', visible: true, span: 6, height: 'standard', customHeightPx: 577, widthRatio: 1, heightPx: 577, freeRect: { x: 0, y: 0, w: 544, h: 577, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'trend-pulse', visible: true, span: 6, height: 'standard', customHeightPx: 468, heightPx: 468, freeRect: { x: 0, y: 1184, w: 544, h: 468, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'context-inspector', visible: true, span: 6, height: 'standard', customHeightPx: 473, heightPx: 473, freeRect: { x: 0, y: 1662, w: 544, h: 473, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'context-events', visible: true, span: 6, height: 'standard', customHeightPx: 468, widthRatio: 0.5625, heightPx: 468, freeRect: { x: 0, y: 2120, w: 306, h: 468, xRatio: 0, wRatio: 0.5625, baseW: 544 } },
      { id: 'file-radar', visible: true, span: 6, height: 'standard', customHeightPx: 468, widthRatio: 0.5643, heightPx: 468, freeRect: { x: 237, y: 2120, w: 307, h: 468, xRatio: 0.4357, wRatio: 0.5643, baseW: 544 } },
      { id: 'command-audit', visible: true, span: 12, height: 'standard', customHeightPx: 468, widthRatio: 1, heightPx: 468, freeRect: { x: 0, y: 2598, w: 544, h: 468, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'agent-collab', visible: true, span: 12, height: 'standard', customHeightPx: 468, widthRatio: 1, heightPx: 468, freeRect: { x: 0, y: 3076, w: 544, h: 468, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'execution-trace', visible: true, span: 12, height: 'standard', customHeightPx: 468, widthRatio: 1, heightPx: 468, freeRect: { x: 0, y: 3554, w: 544, h: 468, xRatio: 0, wRatio: 1, baseW: 544 } },
      { id: 'tech-drawer', visible: true, span: 12, height: 'compact', customHeightPx: 68, widthRatio: 1, heightPx: 68, freeRect: { x: 0, y: 4032, w: 544, h: 68, xRatio: 0, wRatio: 1, baseW: 544 } }
    ]
  };
  const h4 = createFreestyleSourceHarness(382, mixedNarrowSaved);
  const rawSavedBefore = h4.storageMap.get('ag_session_cockpit_layout_v1');
  const all11Ids = [
    'overview-kpi', 'token-breakdown', 'timing-speed', 'trend-pulse',
    'context-inspector', 'context-events', 'file-radar',
    'command-audit', 'agent-collab', 'execution-trace', 'tech-drawer'
  ];
  const fullWidthIds = ['command-audit', 'agent-collab', 'execution-trace', 'tech-drawer'];
  const countOverlaps = (h, ids) => {
    const rects = ids.map(id => {
      const card = h.cards.get(id);
      return {
        id,
        x: parseFloat(card.style.left),
        y: parseFloat(card.style.top),
        w: parseFloat(card.style.width),
        h: Math.max(1, parseFloat(card.style.height) || parseFloat(card.style.minHeight) || card.offsetHeight || 180)
      };
    });
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 1 && oy > 1) overlaps += 1;
      }
    }
    return overlaps;
  };

  // 窄栏 382px：全部按视觉顺序单列满宽且 0 重叠（context-events / file-radar 不应缩成半宽悬空）
  for (const id of all11Ids) {
    assert.equal(c(h4, id).x, 0, `窄栏 382px 下 ${id} 必须单列 x=0`);
    assert.equal(c(h4, id).w, 382, `窄栏 382px 下 ${id} 必须单列满宽 382px`);
  }
  assert.ok(c(h4, 'overview-kpi').y < c(h4, 'token-breakdown').y);
  assert.ok(c(h4, 'token-breakdown').y < c(h4, 'timing-speed').y);
  assert.ok(c(h4, 'context-events').y < c(h4, 'file-radar').y);
  assert.equal(countOverlaps(h4, all11Ids), 0, '窄栏 382px 下不得存在卡片重叠');

  // 拖宽到 802px：可并排卡片自动双列并排，通栏卡保持 802px 满宽，0 重叠
  h4.grid.clientWidth = h4.grid.offsetWidth = 802;
  h4.sandbox.applyCockpitLayoutToDom();
  assert.equal(c(h4, 'overview-kpi').y, c(h4, 'token-breakdown').y, '宽栏 802px 下 overview-kpi 与 token-breakdown 必须同行并排');
  assert.ok(c(h4, 'token-breakdown').x > 390, 'token-breakdown 必须位于右列');
  assert.equal(c(h4, 'timing-speed').y, c(h4, 'trend-pulse').y, '宽栏 802px 下 timing-speed 与 trend-pulse 必须同行并排');
  assert.ok(c(h4, 'trend-pulse').x > 390, 'trend-pulse 必须位于右列');
  assert.equal(c(h4, 'context-inspector').y, c(h4, 'context-events').y, '宽栏 802px 下 context-inspector 与 context-events 必须同行并排');
  assert.ok(c(h4, 'context-events').x > 390, 'context-events 必须位于右列');
  for (const id of fullWidthIds) {
    assert.equal(c(h4, id).x, 0, `宽栏 802px 下通栏卡 ${id} 必须贴左 x=0`);
    assert.equal(c(h4, id).w, 802, `宽栏 802px 下通栏卡 ${id} 必须保持 802px 满宽可读`);
  }
  assert.equal(countOverlaps(h4, all11Ids), 0, '宽栏 802px 下不得存在卡片重叠');

  // 拖回窄栏 382px：全部恢复单列满宽，0 重叠
  h4.grid.clientWidth = h4.grid.offsetWidth = 382;
  h4.sandbox.applyCockpitLayoutToDom();
  for (const id of all11Ids) {
    assert.equal(c(h4, id).x, 0, `拖回窄栏 382px 后 ${id} 必须恢复单列 x=0`);
    assert.equal(c(h4, id).w, 382, `拖回窄栏 382px 后 ${id} 必须恢复单列满宽 382px`);
  }
  assert.equal(countOverlaps(h4, all11Ids), 0, '拖回窄栏 382px 后不得存在卡片重叠');

  // 核对保存配置：顺序、手调宽度、freeRect 逐字节未被篡改
  const rawSavedAfter = h4.storageMap.get('ag_session_cockpit_layout_v1');
  assert.equal(rawSavedAfter, rawSavedBefore, '窄 → 宽 → 窄 临时响应式适配不得改写保存配置');
  const savedAfterObj = JSON.parse(rawSavedAfter);
  assert.deepEqual(
    savedAfterObj.widgets.map(w => w.id).slice(0, 11),
    mixedNarrowSaved.widgets.map(w => w.id),
    '保存配置中的卡片顺序必须原样保留'
  );
  const ceAfter = savedAfterObj.widgets.find(w => w.id === 'context-events');
  const frAfter = savedAfterObj.widgets.find(w => w.id === 'file-radar');
  assert.equal(ceAfter.freeRect.wRatio, 0.5625);
  assert.equal(ceAfter.freeRect.baseW, 544);
  assert.equal(frAfter.freeRect.wRatio, 0.5643);
  assert.equal(frAfter.freeRect.xRatio, 0.4357);
});
