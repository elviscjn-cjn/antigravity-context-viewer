'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const localApi = require('../lib/local-api');
const compactMod = require('../src/renderer/compact-right-pane.js');
const insightsMod = require('../src/renderer/insights-and-views.js');

function createLightweightDom() {
  const docListeners = new Map();
  const winListeners = new Map();

  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const styleMap = new Map();
    let _text = '';
    let _html = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      hidden: false,
      disabled: false,
      isConnected: true,
      title: '',
      value: '',
      placeholder: '',
      type: '',
      dataset: {},
      ownerDocument: null,
      style: new Proxy({}, {
        set(t, k, v) {
          t[k] = String(v);
          styleMap.set(k, String(v));
          return true;
        },
        get(t, k) {
          if (k === 'setProperty') {
            return (p, v) => {
              t[p] = String(v);
              const camel = p.replace(/-([a-z])/g, (_, x) => x.toUpperCase());
              t[camel] = String(v);
              styleMap.set(p, String(v));
            };
          }
          if (k === 'removeProperty') {
            return (p) => {
              delete t[p];
              const camel = p.replace(/-([a-z])/g, (_, x) => x.toUpperCase());
              delete t[camel];
              styleMap.delete(p);
            };
          }
          if (k === 'getPropertyValue') {
            return (p) => styleMap.get(p) || t[p] || '';
          }
          return t[k] || '';
        }
      }),
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get textContent() {
        if (el.children.length > 0) return el.children.map((c) => c.textContent).join('');
        return _text;
      },
      set textContent(v) { el.children = []; _text = String(v ?? ''); },
      get innerHTML() { return _html; },
      set innerHTML(v) { _html = String(v ?? ''); if (!v) el.children = []; },
      get firstChild() { return el.children[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get childElementCount() { return el.children.length; },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get nextElementSibling() { return el.nextSibling; },
      classList: {
        add(...cs) {
          const s = new Set(el.className.split(/\s+/).filter(Boolean));
          cs.forEach((c) => c && s.add(c));
          el.className = [...s].join(' ');
        },
        remove(...cs) {
          const s = new Set(el.className.split(/\s+/).filter(Boolean));
          cs.forEach((c) => s.delete(c));
          el.className = [...s].join(' ');
        },
        toggle(c, f) {
          const on = f === undefined ? !this.contains(c) : Boolean(f);
          if (on) this.add(c); else this.remove(c);
          return on;
        },
        contains(c) { return el.className.split(/\s+/).includes(c); }
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      getBoundingClientRect() { return { left: 16, top: 24, right: 736, bottom: 540, width: 720, height: 516 }; },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch._isFrag) {
          const moved = ch.children.slice();
          ch.children = [];
          for (const item of moved) el.appendChild(item);
          return ch;
        }
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        el.children.push(ch);
        return ch;
      },
      replaceChildren(...nodes) {
        for (const old of el.children) old.parentElement = null;
        el.children = [];
        for (const n of nodes) {
          if (n) el.appendChild(n);
        }
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentElement) ch.remove();
        ch.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, ch);
        else el.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = el.children.indexOf(ch);
        if (idx >= 0) {
          el.children.splice(idx, 1);
          ch.parentElement = null;
        }
        return ch;
      },
      remove() {
        if (el.parentElement) el.parentElement.removeChild(el);
      },
      contains(node) {
        return node === el || el.children.some((c) => c.contains && c.contains(node));
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          if (part === '*') return true;
          let r = part;
          const attrRe = /\[([^\]=*^]+)(?:(\^?=|\*=)"([^"]+)")?\]/g;
          let m;
          while ((m = attrRe.exec(part)) !== null) {
            const [, k, op, val] = m;
            const actual = el.getAttribute(k);
            if (actual === null) return false;
            if (op === '=' && actual !== val) return false;
            if (op === '^=' && !actual.startsWith(val)) return false;
            if (op === '*=' && !actual.includes(val)) return false;
            r = r.replace(m[0], '');
          }
          const idM = r.match(/#([\w-]+)/);
          if (idM) {
            if (el.id !== idM[1]) return false;
            r = r.replace(idM[0], '');
          }
          for (const cm of [...r.matchAll(/\.([\w-]+)/g)]) {
            if (!el.classList.contains(cm[1])) return false;
            r = r.replace(cm[0], '');
          }
          r = r.trim();
          if (r && r.toUpperCase() !== el.tagName) return false;
          return true;
        });
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur.matches && cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches && c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const e = ev || { type: 'click' };
        if (!e.target) e.target = el;
        if (!e.stopPropagation) e.stopPropagation = () => {};
        if (!e.preventDefault) e.preventDefault = () => {};
        const set = listeners.get(e.type);
        if (set) {
          for (const fn of [...set]) fn(e);
        }
        return true;
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el, stopPropagation() {}, preventDefault() {} });
      },
      focus() {
        el.dispatchEvent({ type: 'focus', target: el, stopPropagation() {}, preventDefault() {} });
      },
      blur() {
        el.dispatchEvent({ type: 'blur', target: el, stopPropagation() {}, preventDefault() {} });
      },
      getRootNode() { return doc; }
    };
    return el;
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    visibilityState: 'visible',
    activeElement: null,
    createElement(tag) {
      const n = mkEl(tag);
      n.ownerDocument = doc;
      return n;
    },
    createElementNS(_ns, tag) {
      const n = mkEl(tag);
      n.ownerDocument = doc;
      return n;
    },
    createTextNode(txt) {
      return { nodeType: 3, textContent: String(txt || ''), children: [] };
    },
    createDocumentFragment() {
      const frag = mkEl('fragment');
      frag._isFrag = true;
      frag.ownerDocument = doc;
      return frag;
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
    }
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const computedOverrides = new WeakMap();
  const win = {
    document: doc,
    innerWidth: 1360,
    innerHeight: 840,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle(node) {
      const ov = (node && computedOverrides.get(node)) || {};
      return {
        backgroundColor: ov.backgroundColor || node?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
        color: ov.color || node?.style?.color || '',
        fontFamily: ov.fontFamily || 'system-ui',
        fontWeight: ov.fontWeight || '400',
        display: node?.hidden ? 'none' : (ov.display || 'block'),
        visibility: ov.visibility || 'visible',
        opacity: ov.opacity || '1',
        getPropertyValue(prop) {
          if (ov.vars && Object.prototype.hasOwnProperty.call(ov.vars, prop)) return ov.vars[prop];
          return node?.style?.getPropertyValue?.(prop) || '';
        }
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev?.type);
      if (set) {
        for (const fn of [...set]) fn(ev);
      }
      return true;
    }
  };

  return { doc, win, computedOverrides, listenerCount: name => winListeners.get(name)?.size || 0 };
}

test('1. 精简模式右栏卡片移除内部多余切换键，仅保留右上角概览切换键与顶栏未挂载兜底', () => {
  const { doc } = createLightweightDom();

  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = doc.createElement('div');
  scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
  const nativeTaskSec = doc.createElement('div');
  nativeTaskSec.textContent = '后台运行项';
  scrollBox.appendChild(nativeTaskSec);
  overview.appendChild(scrollBox);
  doc.body.appendChild(overview);

  let activeMode = 'compact';
  const paneCtrl = compactMod.createCompactRightPaneController({
    document: doc,
    onSelectDisplayMode: (m) => { activeMode = m; }
  });

  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail: { sessionId: 's-1', usedTokens: 210000, usedSource: 'reported', limitTokens: 512000, modelKey: 'gemini 4 neon' }
  });
  const qModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: {
      syncState: 'ok',
      fetchedAtMs: Date.now() - 10000,
      planTierName: 'ULTRA',
      activePool: {
        key: 'gemini',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.72 }, { windowKey: 'weekly', remainingFraction: 0.85 }]
      }
    }
  });

  const r = paneCtrl.render(ctxModel, qModel);
  assert.equal(r.mounted, true);

  // 卡片内部上下文标题栏右侧与额度区块底栏右侧均不再渲染多余的「⇄ 完整模式」按钮
  assert.equal(doc.querySelector('[data-testid="ag-compact-header-switch-full"]'), null);
  assert.equal(doc.querySelector('[data-testid="ag-compact-switch-full"]'), null);
  const compactRoot = doc.getElementById(compactMod.COMPACT_ROOT_ID);
  assert.ok(compactRoot);
  assert.equal(compactRoot.textContent.includes('完整模式'), false);

  // 右上角唯一概览切换键正常挂载并可一键切回完整模式
  const topHeader = doc.createElement('div');
  topHeader.getBoundingClientRect = () => ({ left: 900, top: 0, right: 1300, bottom: 36, width: 400, height: 36 });
  const nativeOvBtn = doc.createElement('button');
  nativeOvBtn.setAttribute('aria-label', '切换概览面板');
  nativeOvBtn.getBoundingClientRect = () => ({ left: 1220, top: 6, right: 1248, bottom: 34, width: 28, height: 28 });
  topHeader.appendChild(nativeOvBtn);
  doc.body.appendChild(topHeader);

  const ovToggleCtrl = compactMod.createOverviewModeToggleController({
    document: doc,
    onToggleDisplayMode: () => { activeMode = activeMode === 'compact' ? 'full' : 'compact'; }
  });
  const ovRes = ovToggleCtrl.sync({ displayMode: activeMode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(ovRes.mounted, true);
  const toggleBtn = doc.getElementById('ag-overview-mode-toggle-btn');
  assert.ok(toggleBtn, '右上角唯一概览切换按钮应挂载');
  toggleBtn.click();
  assert.equal(activeMode, 'full');

  // 当右栏概览未挂载时，顶栏故障兜底入口保留正常
  let fallbackTriggered = 0;
  const topAnchor = doc.createElement('div');
  doc.body.appendChild(topAnchor);
  const topbarCtrl = compactMod.createCompactTopbarController({
    document: doc,
    isRightPaneMounted: () => false,
    onSwitchToFull: () => { fallbackTriggered += 1; }
  });
  topbarCtrl.render({ parent: topAnchor }, ctxModel, qModel);
  const fbBtn = doc.querySelector('[data-testid="ag-compact-topbar-switch-full"]');
  assert.ok(fbBtn, '概览未挂载时顶栏故障兜底按钮必须保留');
  fbBtn.click();
  assert.equal(fallbackTriggered, 1);

  topbarCtrl.dispose();
  ovToggleCtrl.dispose();
  paneCtrl.unmount();
});

test('2. Issue #350: readHostThemeConfig 提取 Nord #2E3440 与 JSONC 插件主题 seeds 及 app_storage 兜底', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1060-theme-'));
  try {
    const pluginsDir = path.join(tmpDir, 'plugins');
    const nordThemesDir = path.join(pluginsDir, 'nord-pack', 'themes');
    const lightThemesDir = path.join(pluginsDir, 'one-light-pack', 'themes');
    fs.mkdirSync(nordThemesDir, { recursive: true });
    fs.mkdirSync(lightThemesDir, { recursive: true });

    // 写入包含 // 行注释、/* */ 块注释、URL 字符串与尾逗号的 JSONC 主题文件
    fs.writeFileSync(path.join(nordThemesDir, 'nord.json'), `
      // Nord dark theme definition with https://nordtheme.com/* reference
      {
        "id": "nord",
        "name": "Nord",
        /* Polar Night + Snow Storm seeds */
        "seeds": {
          "background": "#2E3440",
          "foreground": "#D8DEE9",
          "card": "#3B4252",
          "sidebar": "#2E3440",
          "border": "#434C5E",
          "cardBorder": "#4C566A",
          "primary": "#88C0D0",
        },
      }
    `, 'utf8');

    fs.writeFileSync(path.join(lightThemesDir, 'one-light.json'), `
      {
        "id": "one-light",
        "name": "One Light",
        "seeds": {
          "background": "#F5F5F5",
          "foregroundOverride": "#383A42",
          "card": "#EAEAEB",
          "border": "#DBDBDC",
          "primary": "#4078F2",
        }
      }
    `, 'utf8');

    const cfgPath = path.join(tmpDir, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      userSettings: {
        themeMode: 'THEME_MODE_DARK',
        customThemeSeedsDark: {
          preset: 'Nord',
          primaryForegroundOverride: '#2E3440'
        },
        customThemeSeedsLight: {
          preset: 'One Light',
          primary: '#2563EB'
        }
      }
    }), 'utf8');

    const res = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
    assert.equal(res.ok, true);
    assert.equal(res.exists, true);
    assert.equal(res.mode, 'dark');
    assert.equal(res.rawThemeMode, 'THEME_MODE_DARK');
    assert.equal(res.accentDark, '#88c0d0');
    assert.equal(res.accentLight, '#2563EB');

    assert.equal(res.seedsDark.preset, 'Nord');
    assert.equal(res.seedsDark.background, '#2e3440');
    assert.equal(res.seedsDark.foreground, '#d8dee9');
    assert.equal(res.seedsDark.card, '#3b4252');
    assert.equal(res.seedsDark.cardBorder, '#4c566a');
    assert.equal(res.seedsDark.primary, '#88c0d0');
    assert.equal(res.seedsDark.primaryForegroundOverride, '#2e3440');

    assert.equal(res.seedsLight.preset, 'One Light');
    assert.equal(res.seedsLight.background, '#f5f5f5');
    assert.equal(res.seedsLight.foreground, '#383a42');
    assert.equal(res.seedsLight.foregroundOverride, '#383a42');
    assert.equal(res.seedsLight.primary, '#2563eb');

    // 当缺失 background 时，可选读取 app_storage.json 的 hubSurfaceBackgroundColor 兜底且不跨深浅污染
    const cfgNoBg = path.join(tmpDir, 'config-nobg.json');
    const appStoragePath = path.join(tmpDir, 'app_storage.json');
    fs.writeFileSync(cfgNoBg, JSON.stringify({
      userSettings: {
        themeMode: 'THEME_MODE_DARK',
        customThemeSeedsDark: { primary: '#88C0D0' },
        customThemeSeedsLight: { primary: '#4078F2' }
      }
    }), 'utf8');
    fs.writeFileSync(appStoragePath, JSON.stringify({
      hubSurfaceBackgroundColor: '#2E3440'
    }), 'utf8');

    const resFallback = localApi.readHostThemeConfig({
      configPath: cfgNoBg,
      pluginsDir,
      appStoragePath
    });
    assert.equal(resFallback.seedsDark.background, '#2e3440');
    assert.equal(resFallback.seedsLight.background, null, '深色 hubSurfaceBackgroundColor 不得污染浅色种子');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Issue #350: colors.js 解析空格 hsl() 与 oklch()，同步 --ag-host-bg 且尊重 customColors.panelBg 最高优先级', () => {
  const { doc, win, computedOverrides } = createLightweightDom();
  const host = doc.createElement('div');
  host.id = 'ag-context-meter';
  doc.body.appendChild(host);

  win.__AGHostThemeConfig = {
    ok: true,
    mode: 'dark',
    accentDark: '#88c0d0',
    accentLight: '#4078f2',
    seedsDark: {
      preset: 'Nord',
      background: '#2e3440',
      foreground: '#d8dee9',
      card: '#3b4252',
      border: '#4c566a',
      primary: '#88c0d0'
    },
    seedsLight: {
      preset: 'One Light',
      background: '#f5f5f5',
      foreground: '#383a42',
      card: '#eaeaeb',
      border: '#dbdbdc',
      primary: '#4078f2'
    }
  };

  const lsMap = new Map();
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/colors.js'), 'utf8');
  const sb = {
    window: win,
    document: doc,
    host,
    state: { disposed: false },
    el: () => null,
    t: (k) => k,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    localStorage: {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k)
    },
    getComputedStyle: (n) => win.getComputedStyle(n),
    setTimeout: () => 1,
    clearTimeout: () => {},
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON, parseInt, parseFloat, isNaN
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(`${colorsSrc}\n;globalThis.__colorsTestApi = { normalizeHex, getHostZeroLevelBg, setCustomColor, applyTheme, applyHostThemeConfigSnapshot };`, sb);
  const api = sb.__colorsTestApi;

  // CSS Color 4 空格分隔 hsl() 与 oklch() 精确转换及透明过滤
  assert.equal(api.normalizeHex('hsl(220 16% 22% / 1)'), '#2f3541');
  assert.equal(api.normalizeHex('hsl(220 16% 22%)'), '#2f3541');
  assert.equal(api.normalizeHex('hsl(220 16% 22% / 0)'), null);
  assert.equal(api.normalizeHex('hsl(220 16% 22% / 0.5%)'), null);

  const nordOklchHex = api.normalizeHex('oklch(0.321 0.021 255.5)');
  assert.ok(/^#[0-9a-f]{6}$/.test(nordOklchHex), `oklch 应转换为有效 hex: ${nordOklchHex}`);
  assert.notEqual(nordOklchHex, '#181818');
  assert.equal(api.normalizeHex('oklch(1 0 0)'), '#ffffff');
  assert.equal(api.normalizeHex('oklch(0 0 0)'), '#000000');
  assert.equal(api.normalizeHex('oklch(0.6 0.12 240 / 0.005)'), null);

  // 深色 Nord 下根级 CSS 变量写入真实 #2e3440 而非 #181818
  doc.documentElement.setAttribute('data-theme', 'dark');
  api.applyTheme();
  assert.equal(api.getHostZeroLevelBg(false), '#2e3440');
  assert.equal(host.style.getPropertyValue('--ag-host-bg'), '#2e3440');
  assert.equal(doc.documentElement.style.getPropertyValue('--ag-host-bg'), '#2e3440');
  assert.equal(doc.documentElement.style.getPropertyValue('--ag-host-fg'), '#d8dee9');
  assert.equal(doc.documentElement.style.getPropertyValue('--ag-host-card'), '#3b4252');
  assert.equal(doc.documentElement.style.getPropertyValue('--ag-host-border'), '#4c566a');

  // 浅色 One Light #F5F5F5 下不再被纯白 #ffffff 覆盖
  doc.documentElement.setAttribute('data-theme', 'light');
  api.applyTheme();
  assert.equal(api.getHostZeroLevelBg(true), '#f5f5f5');
  assert.equal(host.style.getPropertyValue('--ag-host-bg'), '#f5f5f5');
  assert.equal(doc.documentElement.style.getPropertyValue('--ag-host-bg'), '#f5f5f5');

  // 当无主题种子文件但宿主 :root 提供空格 hsl / oklch --background 变量时，同样自动解析跟随
  win.__AGHostThemeConfig = null;
  api.applyHostThemeConfigSnapshot({ ok: true, seedsDark: {}, seedsLight: {} });
  doc.documentElement.setAttribute('data-theme', 'dark');
  computedOverrides.set(doc.documentElement, { vars: { '--background': 'hsl(220 16% 22% / 1)' } });
  api.applyTheme();
  assert.equal(api.getHostZeroLevelBg(false), '#2f3541');
  assert.equal(host.style.getPropertyValue('--ag-host-bg'), '#2f3541');

  // 用户手动设置的 customColors.panelBg 具有最高优先级，清空后立即回退宿主背景
  api.setCustomColor('panelBg', '#1a2b3c');
  assert.equal(api.getHostZeroLevelBg(false), '#1a2b3c');
  assert.equal(host.style.getPropertyValue('--ag-custom-panel-bg'), '#1a2b3c');
  api.setCustomColor('panelBg', '');
  assert.equal(api.getHostZeroLevelBg(false), '#2f3541');
  assert.equal(host.style.getPropertyValue('--ag-custom-panel-bg'), '');

  // 免重启事件推送更新
  win.dispatchEvent({
    type: 'ag-host-theme-config-updated',
    detail: {
      ok: true,
      mode: 'dark',
      seedsDark: { background: '#282c34', foreground: '#abb2bf' },
      seedsLight: { background: '#fafafa' }
    }
  });
  assert.equal(host.style.getPropertyValue('--ag-host-bg'), '#282c34');
});

test('4. Issue #350: host-settings 与 insights-and-views 跟随非纯黑/非纯白宿主背景并尊重 customColors.panelBg', () => {
  const hostSettingsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/host-settings.js'), 'utf8');
  assert.doesNotMatch(hostSettingsSrc, /--ag-hs-surface:\s*#181818;/);
  assert.doesNotMatch(hostSettingsSrc, /--ag-hs-surface:\s*#fff;/);
  assert.match(hostSettingsSrc, /--ag-hs-surface:\s*var\(--ag-custom-panel-bg,\s*var\(--ag-host-bg,\s*#181818\)\)/);
  assert.match(hostSettingsSrc, /--ag-hs-surface:\s*var\(--ag-custom-panel-bg,\s*var\(--ag-host-bg,\s*#ffffff\)\)/);
  assert.doesNotMatch(hostSettingsSrc, /--ag-hs-surface:[^;]*var\(--background\b/);

  // 验证 insights-and-views 全屏页在 rect.hostEl 自身透明时向上追溯祖先链与 --ag-host-bg，且优先尊重 customColors.panelBg
  const { doc, win, computedOverrides, listenerCount } = createLightweightDom();
  doc.documentElement.setAttribute('data-theme', 'dark');
  doc.documentElement.style.setProperty('--ag-host-bg', '#2e3440');

  const appShell = doc.createElement('div');
  computedOverrides.set(appShell, { backgroundColor: 'rgb(46, 52, 64)' }); // #2E3440
  const sidebar = doc.createElement('aside');
  const btnPlugins = doc.createElement('button');
  btnPlugins.setAttribute('data-testid', 'plugins-button');
  btnPlugins.textContent = 'Customizations';
  sidebar.appendChild(btnPlugins);
  const transparentMain = doc.createElement('main');
  transparentMain.setAttribute('data-testid', 'main-content');
  computedOverrides.set(transparentMain, { backgroundColor: 'rgba(0, 0, 0, 0)' }); // 自身透明
  appShell.appendChild(sidebar);
  appShell.appendChild(transparentMain);
  doc.body.appendChild(appShell);

  const meterHost = doc.createElement('div');
  meterHost.id = 'ag-context-meter';
  doc.body.appendChild(meterHost);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    getInsightsData: () => ({ summary: {}, sessions: [], heatmapCells: [] }),
    tokenData: { firstUseDate: '2026-11-18', summary: {}, dailyMap: {}, insights: { sessionArchives: [] } },
    liveState: { latest: { cacheHitPct: 75 } },
    accountState: { activeAccount: { name: 'Demo' }, accounts: [] }
  });
  ctrl.syncMount('zh-CN');

  win.__agContextMeterViews.openContextDetails();
  const fullPageEl = ctrl.getPageEl();
  assert.ok(fullPageEl && !fullPageEl.hidden, '全屏洞察页应挂载');
  const darkPageBg = fullPageEl.style.getPropertyValue('--ag-si-page-bg').toLowerCase();
  assert.ok(
    darkPageBg === '#2e3440' || darkPageBg === 'rgb(46, 52, 64)',
    `深色 Nord 透明子容器下应向上采到 #2e3440 而非 #151518，实际: ${darkPageBg}`
  );

  // 切换到浅色非纯白预设 #F5F5F5（仅通过根级 CSS 变量 --background 提供，祖先节点全透明）
  ctrl.close?.();
  doc.documentElement.setAttribute('data-theme', 'light');
  doc.documentElement.style.removeProperty('--ag-host-bg');
  computedOverrides.set(appShell, { backgroundColor: 'rgba(0, 0, 0, 0)' });
  computedOverrides.set(doc.documentElement, { vars: { '--background': '#F5F5F5' } });
  win.__agContextMeterViews.openContextDetails();
  const lightPageBg = fullPageEl.style.getPropertyValue('--ag-si-page-bg').toLowerCase();
  assert.equal(lightPageBg, '#f5f5f5', '浅色 #F5F5F5 预设下不得被硬编码 #ffffff 覆盖');

  // 用户手动设置 customColors.panelBg 时拥有最高优先级
  meterHost.style.setProperty('--ag-custom-panel-bg', '#1e293b');
  ctrl.close?.();
  win.__agContextMeterViews.openContextDetails();
  assert.equal(fullPageEl.style.getPropertyValue('--ag-si-page-bg').toLowerCase(), '#1e293b');
  const paletteEvent = 'ag-host-theme-palette-change';
  assert.equal(listenerCount(paletteEvent), 1);
  for (const [bg, tone] of [['#aaaaaa', 'light'], ['#171717', 'dark']]) {
    meterHost.style.setProperty('--ag-custom-panel-bg', bg);
    meterHost.setAttribute('data-panel-tone', tone);
    doc.documentElement.style.setProperty('--ag-custom-panel-bg', bg);
    win.dispatchEvent({ type: paletteEvent });
    assert.equal(fullPageEl.getAttribute('data-ag-page-theme'), tone);
    assert.equal(fullPageEl.style.getPropertyValue('--ag-si-page-bg').toLowerCase(), bg);
  }

  ctrl.destroy?.();
  assert.equal(listenerCount(paletteEvent), 0);
});

test('5. Issue #351: daily_classic 高用量自适应分位 L1..L4、低样本平滑回退、固定阈值切换/快捷预设/自定义输入及图例精确区间', () => {
  const { doc, win } = createLightweightDom();
  const core = require('../lib/meter-core');
  const hmFull = fs.readFileSync(path.join(ROOT, 'src/renderer/heatmap.js'), 'utf8');
  const hmStart = hmFull.indexOf('const OM_PROFILE_HM_STYLE_ID');
  assert.ok(hmStart > 0);
  const hmSrc = hmFull.slice(hmStart);
  const lsStore = new Map();
  win.__AGContextMeterSettings = { uiPreferences: {} };

  const sb = {
    window: win,
    document: doc,
    globalThis: { __AGContextMeterCore: core },
    console, Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k)
    }
  };
  vm.createContext(sb);
  vm.runInContext(hmSrc, sb);

  const renderFn = win.renderProfileHeatmapInto;
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  // 构造 20 天日均 100M ~ 850M 的 Ultra 重度账本（均远高于旧版 60M 上限）
  const ultraValuesM = [
    100, 120, 140, 160, 180,
    220, 250, 280, 310, 340,
    400, 440, 480, 520, 560,
    620, 680, 740, 800, 850
  ];
  const dailyMap = {};
  ultraValuesM.forEach((mVal, idx) => {
    const day = String(idx + 1).padStart(2, '0');
    dailyMap[`2026-11-${day}`] = {
      total: mVal * 1e6,
      input: mVal * 2e5,
      cache: mVal * 7e5,
      output: mVal * 1e5,
      costUSD: mVal * 0.12
    };
  });

  const ctrl = renderFn(mount, {
    firstUseDate: '2026-11-01',
    todayStr: '2026-11-25',
    dailyMap
  }, {
    lang: 'zh-CN',
    theme: 'dark',
    firstUseDate: '2026-11-01',
    todayStr: '2026-11-25'
  });

  assert.ok(mount.querySelector('[data-om-v-daily-classic="true"]'));
  assert.equal(ctrl.getHeatThresholdConfig().mode, 'quantile');

  // 统计 20 个活跃高用量日的等级分布：必须均匀覆盖 L1, L2, L3, L4 四个等级，不再全部拍平为 L4
  const levelCounts = { '0': 0, '1': 0, '2': 0, '3': 0, '4': 0 };
  for (let idx = 0; idx < ultraValuesM.length; idx++) {
    const dk = `2026-11-${String(idx + 1).padStart(2, '0')}`;
    const cell = mount.querySelector(`[data-om-hm-cell="true"][data-date="${dk}"]`);
    assert.ok(cell, `应找到日期格 ${dk}`);
    const lvl = cell.getAttribute('data-level');
    levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
  }
  assert.equal(levelCounts['1'], 5, `L1 应命中 5 天，实际分布: ${JSON.stringify(levelCounts)}`);
  assert.equal(levelCounts['2'], 5, `L2 应命中 5 天，实际分布: ${JSON.stringify(levelCounts)}`);
  assert.equal(levelCounts['3'], 5, `L3 应命中 5 天，实际分布: ${JSON.stringify(levelCounts)}`);
  assert.equal(levelCounts['4'], 5, `L4 应命中 5 天，实际分布: ${JSON.stringify(levelCounts)}`);

  const zeroCell = mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-22"]');
  assert.equal(zeroCell.getAttribute('data-level'), '0');

  // 校验 5 个图例色块 title 与 data-range-label 显示精确区间
  const swatches = [0, 1, 2, 3, 4].map((l) => mount.querySelector(`[data-om-hm-legend-lvl="${l}"]`));
  assert.equal(swatches[0].getAttribute('data-range-label'), 'L0: 0');
  assert.match(swatches[1].getAttribute('data-range-label'), /^L1: >0 – \d+(\.\d+)?M$/);
  assert.match(swatches[2].getAttribute('data-range-label'), /^L2: \d+(\.\d+)?M – \d+(\.\d+)?M$/);
  assert.match(swatches[3].getAttribute('data-range-label'), /^L3: \d+(\.\d+)?M – \d+(\.\d+)?M$/);
  assert.match(swatches[4].getAttribute('data-range-label'), /^L4: > \d+(\.\d+)?M$/);
  assert.ok(swatches[4].title.includes(swatches[4].getAttribute('data-range-label')));

  // 打开「色阶自定义」抽屉，校验 L1~L5 标签旁区间展示、分档基准切换与阈值编辑
  mount.querySelector('[data-om-hm-palette-toggle="true"]').click();
  assert.equal(mount.querySelector('[data-om-hm-lvl-range="0"]').textContent, '0');
  assert.match(mount.querySelector('[data-om-hm-lvl-range="4"]').textContent, /^> \d+(\.\d+)?M$/);

  // 切换到「固定阈值（绝对）」模式 -> 持久化到 localStorage 与 window.__AGContextMeterSettings.uiPreferences.heatThresholdConfig
  mount.querySelector('[data-om-hm-threshold-mode="absolute"]').click();
  assert.equal(ctrl.getHeatThresholdConfig().mode, 'absolute');
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), [3, 15, 60]);
  assert.equal(win.__AGContextMeterSettings.uiPreferences.heatThresholdConfig.mode, 'absolute');
  assert.equal(JSON.parse(lsStore.get('ag_heat_threshold_config_v1')).mode, 'absolute');

  // 默认标准 [3M, 15M, 60M] 下，100M 全部 > 60M 为 L4
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-01"]').getAttribute('data-level'), '4');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').getAttribute('data-range-label'), 'L4: > 60M');

  // 点击一键快捷预设：重度 Ultra (80M / 240M / 600M) -> 立即生效
  mount.querySelector('[data-om-hm-threshold-preset="ultra"]').click();
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), [80, 240, 600]);
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="1"]').getAttribute('data-range-label'), 'L1: >0 – 80M');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="2"]').getAttribute('data-range-label'), 'L2: 80M – 240M');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="3"]').getAttribute('data-range-label'), 'L3: 240M – 600M');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').getAttribute('data-range-label'), 'L4: > 600M');
  // 100M (11-01) -> L2, 310M (11-09) -> L3, 850M (11-20) -> L4
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-01"]').getAttribute('data-level'), '2');
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-09"]').getAttribute('data-level'), '3');
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-20"]').getAttribute('data-level'), '4');

  // 点击轻量预设 (1M / 5M / 20M)
  mount.querySelector('[data-om-hm-threshold-preset="light"]').click();
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), [1, 5, 20]);
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').getAttribute('data-range-label'), 'L4: > 20M');

  // 自定义编辑 3 个分界输入框 (150 / 350 / 700) 并验证自动递增校验
  const inp0 = mount.querySelector('[data-om-hm-threshold-input="0"]');
  const inp1 = mount.querySelector('[data-om-hm-threshold-input="1"]');
  const inp2 = mount.querySelector('[data-om-hm-threshold-input="2"]');
  inp0.value = '150';
  inp1.value = '350';
  inp2.value = '700';
  inp2.dispatchEvent({ type: 'change', target: inp2 });
  assert.deepEqual(Array.from(ctrl.getHeatThresholdConfig().thresholdsM), [150, 350, 700]);
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-02"]').getAttribute('data-level'), '1'); // 120M <= 150M
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-06"]').getAttribute('data-level'), '2'); // 220M <= 350M
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-12"]').getAttribute('data-level'), '3'); // 440M <= 700M
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-19"]').getAttribute('data-level'), '4'); // 800M > 700M
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="3"]').getAttribute('data-range-label'), 'L3: 350M – 700M');

  // 输入非递增数值（如 200 / 100 / 50）自动递增修正
  const i0 = mount.querySelector('[data-om-hm-threshold-input="0"]');
  const i1 = mount.querySelector('[data-om-hm-threshold-input="1"]');
  const i2 = mount.querySelector('[data-om-hm-threshold-input="2"]');
  i0.value = '200';
  i1.value = '100';
  i2.value = '50';
  i2.dispatchEvent({ type: 'change', target: i2 });
  const fixedThresholds = ctrl.getHeatThresholdConfig().thresholdsM;
  assert.ok(fixedThresholds[0] < fixedThresholds[1] && fixedThresholds[1] < fixedThresholds[2], `应自动递增修正: ${fixedThresholds}`);

  // 切回自动分位，且当活跃正值样本 < 4 天（仅 2 天: 2M 与 200M）时平滑回退到默认绝对阈值 [3M, 15M, 60M]
  mount.querySelector('[data-om-hm-threshold-mode="quantile"]').click();
  ctrl.update({
    firstUseDate: '2026-11-01',
    todayStr: '2026-11-10',
    dailyMap: {
      '2026-11-02': { total: 2 * 1e6, costUSD: 0.2 },
      '2026-11-05': { total: 200 * 1e6, costUSD: 20 }
    }
  });
  const fbSpec = ctrl.getState().classicScaleSpec;
  assert.equal(fbSpec.fallbackToAbsolute, true);
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-02"]').getAttribute('data-level'), '1');
  assert.equal(mount.querySelector('[data-om-hm-cell="true"][data-date="2026-11-05"]').getAttribute('data-level'), '4');
  assert.equal(mount.querySelector('[data-om-hm-legend-lvl="4"]').getAttribute('data-range-label'), 'L4: > 60M');

  ctrl.destroy();
});
