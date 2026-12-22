'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const localApi = require('../lib/local-api');

function loadColorsHelpers(withObserver = false) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const styleProps = new Map();
  const rootStyleProps = new Map();
  const attrs = new Map();
  const events = new EventTarget();
  const makeStyleProxy = (map) => ({
    setProperty: (k, v) => map.set(k, String(v)),
    removeProperty: (k) => map.delete(k),
    getPropertyValue: (k) => map.get(k) || ''
  });
  const host = {
    style: makeStyleProxy(styleProps),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k)
  };
  const docEl = {
    style: makeStyleProxy(rootStyleProps),
    getAttribute: (k) => (k === 'data-theme' ? 'dark' : null),
    classList: { contains: () => false }
  };
  const bodyEl = {
    style: makeStyleProxy(new Map()),
    getAttribute: () => null,
    classList: { contains: () => false }
  };
  let hostThemeResponse = { ok: true, mode: 'dark' };
  const ls = new Map();
  const sb = {
    host,
    state: { disposed: false },
    activeDisposers: new Set(),
    el: () => null,
    t: (k) => k,
    console,
    Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
    setTimeout: () => 0,
    clearTimeout: () => {},
    CustomEvent,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k)
    },
    document: {
      documentElement: docEl,
      body: bodyEl,
      head: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: makeStyleProxy(new Map()), setAttribute: () => {}, remove: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    window: {
      getComputedStyle: (node) => ({
        backgroundColor: node.style.getPropertyValue('background-color'),
        color: '',
        getPropertyValue: (prop) => (node === docEl ? (rootStyleProps.get(prop) || '') : '')
      }),
      matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
      contextMeterAPI: {
        hostTheme: async () => hostThemeResponse
      }
    },
    globalThis: {}
  };
  if (withObserver) {
    sb.document.head = {};
    sb.getComputedStyle = sb.window.getComputedStyle;
    let changed;
    let scheduled;
    sb.MutationObserver = class {
      constructor(fn) { this.fn = fn; }
      observe(node) { if (node === sb.document.head) changed = this.fn; }
      disconnect() {}
    };
    sb.setTimeout = (fn, delay) => { if (delay === 120) scheduled = fn; return 1; };
    sb.headChanged = () => { changed(); scheduled(); };
  }
  sb.window.document = sb.document;
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return {
    sb,
    hostStyle: styleProps,
    rootStyle: rootStyleProps,
    setHostThemeResponse: (res) => { hostThemeResponse = res; }
  };
}

test('Issue #350: JSONC preserves punctuation, quotes and comment markers inside strings', () => {
  const source = String.raw`{ // comment
    "label": "Nord,] // /* */ \"quoted\" ,}", "seeds": [1, 2, /* tail */ ], }`;
  assert.deepEqual(localApi.parseJsoncSafe(source), { label: 'Nord,] // /* */ "quoted" ,}', seeds: [1, 2] });
});

test('Issue #350: readHostThemeConfig reads full config.json seeds, JSONC plugin themes, and app_storage fallback', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue350-theme-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const pluginsDir = path.join(tmpDir, 'plugins');
  const pluginThemesDir = path.join(pluginsDir, 'my-nord-plus', 'themes');
  const disabledThemesDir = path.join(pluginsDir, 'disabled-theme', 'themes');
  fs.mkdirSync(pluginThemesDir, { recursive: true });
  fs.mkdirSync(disabledThemesDir, { recursive: true });

  // JSONC plugin theme with comments and trailing commas
  fs.writeFileSync(path.join(pluginThemesDir, 'nord-aurora.json'), `{
    // Aurora custom dark theme
    "id": "nord-aurora",
    "label": "Nord Aurora",
    "mode": "dark",
    "seeds": {
      "background": "#2E3440",
      "foreground": "#D8DEE9",
      "primary": "#88C0D0",
      "card": "#3B4252",
      "sidebar": "#272C36",
      "border": "#4C566A88",
    },
  }`, 'utf8');

  fs.writeFileSync(path.join(pluginThemesDir, 'a-light.json'), JSON.stringify({
    label: 'Nord Aurora', mode: 'light', seeds: { card: '#eeeeee' }
  }), 'utf8');

  // Disabled plugin using same label must be ignored
  fs.writeFileSync(path.join(disabledThemesDir, 'override.json'), JSON.stringify({
    id: 'override',
    label: 'Nord Aurora',
    mode: 'dark',
    seeds: { background: '#FF0000', foreground: '#000000', primary: '#00FF00' }
  }), 'utf8');

  fs.writeFileSync(cfgPath, JSON.stringify({
    plugins: {
      'my-nord-plus': { enabled: true },
      'disabled-theme': { enabled: false }
    },
    userSettings: {
      themeMode: 'THEME_MODE_DARK',
      customThemeSeedsDark: {
        preset: 'Nord Aurora',
        background: '#2E3440',
        foregroundOverride: '#E5E9F0',
        primary: '#88C0D0',
        primaryForegroundOverride: '#2E3440'
      },
      customThemeSeedsLight: {
        preset: 'One Light',
        background: '#F5F5F5',
        foregroundOverride: '#383A42',
        primary: '#4078F2'
      }
    }
  }), 'utf8');

  const res = localApi.readHostThemeConfig({ configPath: cfgPath });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'dark');
  assert.equal(res.accentDark, '#88C0D0');
  assert.equal(res.accentLight, '#4078F2');
  assert.equal(res.seedsDark.background, '#2e3440');
  assert.equal(res.seedsDark.foreground, '#e5e9f0');
  assert.equal(res.seedsLight.background, '#f5f5f5');
  assert.equal(res.seedsLight.foreground, '#383a42');
  assert.equal(res.seedsDark.card, '#3b4252', 'only the enabled matching theme contributes surfaces');
  assert.equal(res.seedsDark.sidebar, '#272c36');
  assert.equal(res.seedsDark.border, '#4c566a88');

  // app_storage fallback when config.json has no customThemeSeedsDark.background
  const bareCfgPath = path.join(tmpDir, 'bare-config.json');
  const appStoragePath = path.join(tmpDir, 'app_storage.json');
  fs.writeFileSync(bareCfgPath, JSON.stringify({ userSettings: { themeMode: 'THEME_MODE_DARK' } }), 'utf8');
  fs.writeFileSync(appStoragePath, JSON.stringify({
    hubSurfaceBackgroundColor: '#2E3440',
    'theme-preset-dark': 'Nord'
  }), 'utf8');

  const fbRes = localApi.readHostThemeConfig({ configPath: bareCfgPath, appStoragePath });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.seedsDark.background, '#2e3440');
  assert.equal(fbRes.seedsDark.backgroundSource, 'app_storage');
  assert.equal(fbRes.seedsLight.background, null, 'dark storage must not bleed into light palette');
});

const nord = {
  ok: true,
  seedsDark: { background: '#2E3440', foreground: '#D8DEE9', card: '#3B4252', border: '#4C566A88' },
  seedsLight: { background: '#F5F5F5', foreground: '#383A42', card: '#F1F1F1' }
};

test('Issue #350: CSS Color 4 and translucent borders survive the renderer bridge', async () => {
  const { sb, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  assert.equal(sb.normalizeHex('hsl(220deg 16% 22% / 1)'), '#2f3541');
  assert.equal(sb.normalizeHex('hsl(220 16% 22% / 0)'), null);
  assert.equal(sb.normalizeHex('oklab(0.5 0 0)'), '#636363');
  assert.equal(sb.normalizeHex('oklab(50% 0% 0% / 0)'), null);
  assert.equal(sb.normalizeHex('oklch(0.5 0.1 0.5turn)'), sb.normalizeHex('oklab(0.5 -0.1 0)'));
  setHostThemeResponse(nord);
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-border'), '#4c566a88');
});

test('Issue #350: foreground and card follow manual background, clearing restores the host', async () => {
  const { sb, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  setHostThemeResponse(nord);
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-fg'), '#d8dee9');
  sb.setCustomColor('panelBg', '#ffffff');
  assert.equal(hostStyle.get('--ag-custom-panel-bg'), '#ffffff');
  assert.equal(hostStyle.get('--ag-host-bg'), '#2e3440', 'native surfaces must retain the host palette');
  assert.equal(hostStyle.get('--ag-host-fg'), '#18181b');
  assert.equal(hostStyle.get('--ag-panel-card'), hostStyle.get('--ag-host-card'));
  assert.notEqual(hostStyle.get('--ag-host-card'), '#3b4252');
  sb.setCustomColor('panelBg', '#101010');
  sb.syncHostThemeSurfaceCssVars(true);
  assert.equal(hostStyle.get('--ag-host-fg'), '#ececef');
  assert.notEqual(hostStyle.get('--ag-host-card'), '#f1f1f1');
  sb.setCustomColor('panelBg', '');
  assert.equal(hostStyle.get('--ag-host-fg'), '#d8dee9');
  assert.equal(hostStyle.get('--ag-host-card'), '#3b4252');
});

test('Issue #350: live CSS beats app storage, explicit configuration wins, stale reads stay ignored', async () => {
  const { sb, hostStyle, rootStyle, setHostThemeResponse } = loadColorsHelpers();
  const fallback = { ok: true, seedsDark: { background: '#181818', backgroundSource: 'app_storage', primary: '#87ceeb' } };
  setHostThemeResponse(fallback);
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-bg'), '#181818');
  assert.equal(hostStyle.has('--ag-panel-card'), false, 'a stock surface keeps its original popup colors');
  rootStyle.set('--background', '#002B36');
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-bg'), '#002b36');
  let finish;
  setHostThemeResponse(new Promise(resolve => { finish = resolve; }));
  const pending = sb.refreshHostAccentFromConfigBridge();
  sb.window.dispatchEvent(new CustomEvent('ag-host-theme-config-updated', { detail: nord }));
  assert.equal(hostStyle.get('--ag-host-bg'), '#2e3440');
  finish(fallback);
  await pending;
  assert.equal(hostStyle.get('--ag-host-bg'), '#2e3440');
  setHostThemeResponse({ ok: true, seedsDark: {} });
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-bg'), '#002b36');
  sb.state.disposed = true;
  for (const cleanup of sb.activeDisposers) cleanup();
  sb.window.dispatchEvent(new CustomEvent('ag-host-theme-config-updated', { detail: nord }));
  assert.equal(hostStyle.get('--ag-host-bg'), '#002b36');
});

test('Issue #350: a theme collection selects the matching mode before its filename, skipping oversized JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue350-collection-'));
  const themes = path.join(dir, 'plugins', 'colors', 'themes');
  fs.mkdirSync(themes, { recursive: true });
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    userSettings: {
      customThemeSeedsDark: { preset: 'Aurora' },
      customThemeSeedsLight: { preset: 'Aurora' }
    }
  }));
  fs.writeFileSync(path.join(themes, 'a.json'), JSON.stringify({
    label: 'Aurora', seeds: { background: '#ff0000' }, padding: 'x'.repeat(65536)
  }));
  fs.writeFileSync(path.join(themes, 'aurora.jsonc'), JSON.stringify({ themes: [
    { name: 'Aurora', mode: 'light', seeds: { background: '#f5f5f5', border: '#abc8' } },
    { name: 'Aurora', mode: 'dark', seeds: { background: '#2e3440', primary: '#88c0d0' } }
  ] }));
  const { seedsLight, seedsDark } = localApi.readHostThemeConfig({ configPath });
  assert.equal(seedsLight.background, '#f5f5f5');
  assert.equal(seedsLight.border, '#abc8');
  assert.equal(seedsDark.background, '#2e3440');
  assert.equal(seedsDark.primary, '#88c0d0');
});

test('Issue #350: a computed CSS surface takes precedence over the last disk background', async () => {
  const { sb, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  setHostThemeResponse({ ok: true, seedsDark: { background: '#181818', backgroundSource: 'app_storage' } });
  sb.document.body.style.setProperty('background-color', 'rgb(0, 43, 54)');
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-bg'), '#002b36');
  sb.document.body.style.setProperty('background-color', 'rgba(0, 0, 0, 0)');
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-bg'), '#181818');
});

test('Issue #350: empty normalized names cannot select a theme and JSONC filename is a last resort', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue350-seeds-'));
  const themes = path.join(dir, 'plugins', 'pack', 'themes');
  fs.mkdirSync(themes, { recursive: true });
  const configPath = path.join(dir, 'config.json');
  const lookup = preset => {
    fs.writeFileSync(configPath, JSON.stringify({ userSettings: { customThemeSeedsDark: { preset } } }));
    return localApi.readHostThemeConfig({ configPath, appStoragePath: path.join(dir, 'none.json') }).seedsDark;
  };
  fs.writeFileSync(path.join(themes, 'colorful.jsonc'), JSON.stringify({
    id: '', name: '   ', seeds: { background: '#131522' }
  }));
  assert.equal(lookup('.json').background, null);
  assert.equal(lookup('colorful').background, '#131522');
  assert.equal(lookup('colorful.jsonc').background, '#131522');
  fs.writeFileSync(path.join(themes, 'other.json'), JSON.stringify({
    id: 'Colorful', mode: 'dark', seeds: { background: '#283040' }
  }));
  assert.equal(lookup('colorful').background, '#283040', 'an explicit id takes priority over a filename');
});

test('Issue #350: CSS Color 4 seeds and functional border alpha agree on disk and in live CSS', async () => {
  const { sb, rootStyle, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  const configPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue350-lab-')), 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ userSettings: { customThemeSeedsDark: {
    background: 'oklab(50% 0% 0%)', border: 'rgb(255 255 255 / 12%)', cardBorder: 'hsla(0, 0%, 100%, .5)'
  } } }));
  const snapshot = localApi.readHostThemeConfig({ configPath });
  assert.equal(snapshot.seedsDark.background, '#636363');
  assert.equal(snapshot.seedsDark.border, '#ffffff1f');
  assert.equal(snapshot.seedsDark.cardBorder, '#ffffff80');
  for (const value of ['oklab(0.5 -0.1 0)', 'oklab(50% -10% 2%)', 'oklab(50% 0 0 / 0)']) {
    assert.equal(localApi.normalizeHostThemeSeedColor(value), sb.normalizeHex(value));
  }
  for (const value of ['oklab(% % %)', 'oklab(50% a b)']) {
    assert.equal(localApi.normalizeHostThemeSeedColor(value), null);
    assert.equal(sb.normalizeHex(value), null);
  }
  setHostThemeResponse(snapshot);
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-border'), '#ffffff80');
  rootStyle.set('--border', 'rgb(255 255 255 / 12%)');
  setHostThemeResponse({ ok: true, seedsDark: {} });
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-border'), '#ffffff1f');
  setHostThemeResponse({ ok: true, seedsDark: { cardBorder: 'rgba(255,255,255,0.2)' } });
  await sb.refreshHostAccentFromConfigBridge();
  assert.equal(hostStyle.get('--ag-host-border'), '#ffffff33');
});

test('Issue #350: live stock surfaces outrank an old colored app_storage sample in both modes', () => {
  const { sb, rootStyle } = loadColorsHelpers();
  sb.applyHostThemeConfigSnapshot({ ok: true,
    seedsDark: { background: '#2e3440', backgroundSource: 'app_storage' },
    seedsLight: { background: '#f5f5f5', backgroundSource: 'app_storage' }
  });
  for (const [light, disk, stock] of [[false, '#2e3440', '#181818'], [true, '#f5f5f5', '#ffffff']]) {
    rootStyle.delete('--background');
    assert.equal(sb.getHostZeroLevelBg(light), disk);
    rootStyle.set('--background', stock);
    assert.equal(sb.getHostZeroLevelBg(light), stock);
  }
});

test('Issue #350: accent text follows actual panel and card contrast without changing the brand color', async () => {
  const { sb, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  setHostThemeResponse({ ...nord, accentDark: '#88c0d0' });
  await sb.refreshHostAccentFromConfigBridge();
  for (const bg of ['#ffffff', '#101010', '#777777', '']) {
    sb.setCustomColor('panelBg', bg);
    const text = hostStyle.get('--ag-host-accent-text');
    assert.equal(hostStyle.get('--ag-host-accent'), '#88c0d0');
    for (const surface of [bg || '#2e3440', hostStyle.get('--ag-host-card')]) {
      assert.ok(sb.computeContrastRatio(text, surface) >= 4.5, text + ' on ' + surface);
    }
  }
  assert.equal(hostStyle.get('--ag-host-accent-text'), '#88c0d0');
});

test('Issue #350: changing only a secondary host accent refreshes controls without waiting for focus', async () => {
  const { sb, hostStyle, rootStyle } = loadColorsHelpers(true);
  for (const key of ['--color-primary', '--vscode-button-background', '--brand-accent', '--ring']) {
    rootStyle.set(key, '#007fcc');
    sb.headChanged();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(hostStyle.get('--ag-host-accent'), '#007fcc', key);
    rootStyle.set(key, '#d0d122');
    sb.headChanged();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(hostStyle.get('--ag-host-accent'), '#d0d122', key);
    rootStyle.delete(key);
  }
});

test('Issue #350: chat canvas wins over a theme and clearing both leaves no stale CSS on the host or document', () => {
  const { sb, hostStyle, rootStyle } = loadColorsHelpers();
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const start = source.indexOf('const syncHostChatCanvasBg =');
  const end = source.indexOf('\n  };', start);
  sb.setStylePropIfChanged = (node, key, next) => node.style.setProperty(key, next);
  sb.removeAttrIfPresent = (node, key) => node.removeAttribute(key);
  const sync = vm.runInContext(source.slice(start, end + 5) + '\n syncHostChatCanvasBg', sb);
  sb.applyHostThemeConfigSnapshot(nord);
  assert.equal(sync(), '#2e3440');
  sb.document.querySelector = query => query === 'main' ? sb.document.body : null;
  sb.document.body.style.setProperty('background-color', '#002b36');
  assert.equal(sync(), '#002b36');
  sb.document.body.style.removeProperty('background-color');
  sb.applyHostThemeConfigSnapshot({ ok: true, seedsDark: {} });
  sync();
  assert.ok(!hostStyle.get('--ag-host-chat-bg'));
  assert.ok(!rootStyle.get('--ag-host-chat-bg'));
  sb.document.body.style.setProperty('background-color', '#ffffff');
  assert.equal(sync(), '', 'a light canvas must not override a forced dark palette');
  sb.syncHostThemeSurfaceCssVars(true);
  assert.equal(sync(), '#ffffff');
});

test('Issue #350: already-mounted settings clear same-tone manual colors even if the accent stays unchanged', async () => {
  const { sb, hostStyle, setHostThemeResponse } = loadColorsHelpers();
  let mounted;
  sb.syncHostSettingsThemeAttrs = () => { mounted = hostStyle.get('--ag-custom-panel-bg'); };
  setHostThemeResponse({ ...nord, accentDark: '#88c0d0' });
  await sb.refreshHostAccentFromConfigBridge();
  for (const value of ['#ffffff', '#001122', '#112233', '']) {
    sb.setCustomColor('panelBg', value);
    assert.equal(mounted || '', value);
  }
});

test('Issue #350: a tinted sidebar cannot recolor the stock light canvas', () => {
  const { sb, rootStyle, hostStyle } = loadColorsHelpers();
  rootStyle.set('--background', '#fff');
  rootStyle.set('--sidebar', '#f4f4f5');
  rootStyle.set('--foreground', '#18181b');
  sb.document.body.style.setProperty('background-color', 'rgb(255,255,255)');
  sb.syncHostThemeSurfaceCssVars(true);
  assert.equal(hostStyle.get('--ag-host-bg'), '#ffffff');
  assert.ok(!hostStyle.has('--ag-host-theme-bg'));
  assert.ok(!hostStyle.has('--ag-panel-card'));
  rootStyle.delete('--background');
  sb.document.body.style.removeProperty('background-color');
  assert.equal(sb.getHostZeroLevelBg(true), '#f4f4f5');
});

test('Issue #350: opposite-mode CSS cannot supply an invisible translucent border', () => {
  const { sb, rootStyle } = loadColorsHelpers();
  for (const [light, hostBg, line] of [[true, '#181818', '#ffffff24'], [false, '#ffffff', '#0000001f']]) {
    rootStyle.set('--background', hostBg);
    rootStyle.set('--border', line);
    const colors = sb.resolveHostThemeSurfaceTokens(light);
    assert.notEqual(colors.border, line);
    assert.ok(sb.computeContrastRatio(colors.border, colors.bg) > 1.2);
    rootStyle.set('--border', light ? '#0000001f' : '#ffffff24');
    assert.equal(sb.resolveHostThemeSurfaceTokens(light).border, rootStyle.get('--border'));
  }
});

test('Issue #350: mid-tone overrides choose the same direction for panel ink and menu tone', () => {
  const { sb, rootStyle, hostStyle } = loadColorsHelpers();
  rootStyle.set('--foreground', '#fff');
  for (const [color, tone] of [['#767676', 'light'], ['#777777', 'light'], ['#808080', 'light'], ['#00a000', 'light'], ['#747474', 'dark']]) {
    sb.setCustomColor('panelBg', color);
    assert.equal(sb.host.getAttribute('data-panel-tone'), tone, color);
    const fg = hostStyle.get('--ag-host-fg');
    assert.ok(sb.computeContrastRatio(fg, color) >= 4.5, color);
    assert.ok(sb.computeContrastRatio(fg, tone === 'light' ? '#ffffff' : '#252528') >= 4.5, color);
  }
});

test('Issue #350: layered host surface tokens adapt cleanly across dark/light custom themes, custom panelBg, and stock fallbacks with WCAG AA contrast', async () => {
  const { sb, hostStyle, rootStyle, setHostThemeResponse } = loadColorsHelpers();
  const themes = [
    { name: 'slate-dark', light: false, cfg: { ok: true, seedsDark: { background: '#282c34', foreground: '#abb2bf', primary: '#61afef' } } },
    { name: 'nord-dark', light: false, cfg: nord },
    { name: 'solarized-dark', light: false, cfg: { ok: true, seedsDark: { background: '#002b36', card: '#073642', foreground: '#93a1a1', border: '#586e75' } } },
    { name: 'pure-black', light: false, cfg: { ok: true, seedsDark: { background: '#000000', foreground: '#ffffff' } } },
    { name: 'sepia-light', light: true, cfg: { ok: true, seedsLight: { background: '#f5efe6', foreground: '#3d3228', primary: '#b45309' } } },
    { name: 'mint-light', light: true, cfg: { ok: true, seedsLight: { background: '#eef6f2', foreground: '#1b362d', primary: '#0f766e' } } },
    { name: 'one-light', light: true, cfg: { ok: true, seedsLight: { background: '#f5f5f5', card: '#eaeaeb', foreground: '#383a42' } } }
  ];

  for (const t of themes) {
    sb.setCustomColor('panelBg', '');
    setHostThemeResponse(t.cfg);
    await sb.refreshHostAccentFromConfigBridge();
    sb.syncHostThemeSurfaceCssVars(t.light);
    const tokens = sb.resolveHostThemeSurfaceTokens(t.light);

    for (const [label, bg] of [
      ['bg', tokens.bg],
      ['card', tokens.card],
      ['surface', tokens.surface],
      ['inset', tokens.inset],
      ['elevated', tokens.elevated]
    ]) {
      assert.match(bg, /^#[0-9a-f]{6}$/, `${t.name} ${label} must be normalized hex`);
      assert.ok(sb.computeContrastRatio(tokens.fg, bg) >= 4.5, `${t.name} fg ${tokens.fg} vs ${label} ${bg}`);
    }
    assert.ok(sb.computeContrastRatio(tokens.secondary, tokens.bg) >= 4.5, `${t.name} secondary on bg`);
    assert.ok(sb.computeContrastRatio(tokens.muted, tokens.bg) >= 4.5, `${t.name} muted on bg`);

    // Non-stock themed surfaces expose --ag-panel-* layered tokens and never lock to obsidian
    if (t.name !== 'pure-black') {
      assert.equal(hostStyle.get('--ag-panel-card'), tokens.card, `${t.name} --ag-panel-card`);
      assert.equal(hostStyle.get('--ag-panel-surface'), tokens.surface, `${t.name} --ag-panel-surface`);
      assert.equal(hostStyle.get('--ag-panel-inset'), tokens.inset, `${t.name} --ag-panel-inset`);
      assert.equal(hostStyle.get('--ag-panel-elevated'), tokens.elevated, `${t.name} --ag-panel-elevated`);
      assert.notEqual(tokens.card, '#151517', `${t.name} card must not lock to obsidian`);
      assert.notEqual(tokens.inset, '#111113', `${t.name} inset must not lock to obsidian`);
      assert.notEqual(tokens.surface, '#1d1d20', `${t.name} surface must not lock to obsidian`);
    }
    // Slate dark surface hierarchy is distinct from canvas and preserves cool slate hue (b > r)
    if (t.name === 'slate-dark') {
      assert.equal(tokens.bg, '#282c34');
      assert.notEqual(tokens.card, tokens.bg);
      assert.notEqual(tokens.inset, tokens.bg);
      assert.notEqual(tokens.surface, tokens.card);
      for (const hex of [tokens.card, tokens.surface, tokens.inset, tokens.elevated]) {
        const rgb = sb.hexToRgb(hex);
        assert.ok(rgb.b > rgb.r, `slate dark derived surface ${hex} must keep slate blue-grey tint`);
      }
    }
  }

  // Stock dark and stock light keep --ag-panel-* unset while still providing readable --ag-host-* tokens
  sb.setCustomColor('panelBg', '');
  setHostThemeResponse({ ok: true, seedsDark: {}, seedsLight: {} });
  await sb.refreshHostAccentFromConfigBridge();
  for (const [light, stockBg] of [[false, '#181818'], [true, '#ffffff']]) {
    rootStyle.set('--background', stockBg);
    sb.syncHostThemeSurfaceCssVars(light);
    assert.equal(hostStyle.get('--ag-host-bg'), stockBg);
    assert.equal(hostStyle.has('--ag-panel-card'), false);
    assert.equal(hostStyle.has('--ag-panel-surface'), false);
    assert.equal(hostStyle.has('--ag-panel-inset'), false);
    assert.equal(hostStyle.has('--ag-panel-elevated'), false);
    assert.ok(hostStyle.get('--ag-host-surface'));
    assert.ok(hostStyle.get('--ag-host-surface-inset'));
    assert.ok(hostStyle.get('--ag-host-surface-elevated'));
  }

  // Cross-tone custom panelBg overrides derive contrast-safe layered surfaces for both directions
  for (const [hostIsLight, customBg, expectedTone] of [
    [true, '#1e293b', 'dark'],
    [false, '#faf4e8', 'light'],
    [false, '#777777', 'light']
  ]) {
    sb.setCustomColor('panelBg', customBg);
    sb.syncHostThemeSurfaceCssVars(hostIsLight);
    assert.equal(sb.host.getAttribute('data-panel-tone'), expectedTone, customBg);
    const fg = hostStyle.get('--ag-host-fg');
    for (const v of ['--ag-panel-card', '--ag-panel-surface', '--ag-panel-inset', '--ag-panel-elevated']) {
      const surf = hostStyle.get(v);
      assert.ok(surf, `${customBg} must populate ${v}`);
      assert.ok(sb.computeContrastRatio(fg, surf) >= 4.5, `${customBg} fg ${fg} vs ${v} ${surf}`);
    }
  }
  sb.setCustomColor('panelBg', '');
});

test('Issue #350: Full Workbench (#fsp-root) and related workbench panes have zero hardcoded obsidian lock-in', () => {
  const rootDir = path.join(__dirname, '..');
  const styles = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'styles.css'), 'utf8');
  const fspStart = styles.indexOf('.fsp-root,\n    .fsp-pbar,');
  assert.ok(fspStart > 0, 'styles.css must contain .fsp-root token block');
  const fspTokenBlock = styles.slice(fspStart, styles.indexOf('.fsp-topchrome', fspStart));

  // Verify zero hardcoded obsidian or static white lock-in inside .fsp-root dark & light token blocks
  for (const token of ['--fsp-card-bg', '--fsp-pop-bg', '--fsp-btn-bg', '--fsp-input-bg', '--fsp-guide-bg', '--fsp-fsbar-bg', '--fsp-ln', '--fsp-chrome-bg']) {
    const matches = fspTokenBlock.match(new RegExp(`${token}\\s*:\\s*([^;]+);`, 'g')) || [];
    assert.ok(matches.length >= 2, `${token} must be declared for both dark and light modes`);
    for (const decl of matches) {
      assert.doesNotMatch(decl, /:\s*#[0-9a-f]{3,8}\s*;/i, `${token} must derive from host tokens, not hardcoded hex: ${decl}`);
      assert.match(decl, /var\(--|color-mix\(/, `${token} must use CSS vars or color-mix: ${decl}`);
    }
  }
  assert.match(fspTokenBlock, /:host\(\[data-theme="light"\]:not\(\[data-panel-tone="dark"\]\)\)\s+\.fsp-root/);
  assert.match(fspTokenBlock, /\.fsp-root\s*\{[^}]*background:\s*var\(--fsp-bg\)/);
  assert.match(styles, /:host\(\[data-dock="page"\]\)\s+#panel\[data-panel-docked="true"\]\s+#pane-ctx-session/);

  // Verify related workbench modules consume host tokens instead of static obsidian/white lock-in
  const moduleChecks = [
    ['src/renderer/compact-right-pane.js', /--ag-cp-card-bg:\s*var\(--ag-panel-card,/],
    ['src/renderer/requests-table.js', /--rt-surface-head:\s*var\(--ag-panel-surface,/],
    ['src/renderer/execution-trace.js', /--om-bg:\s*var\(--ag-custom-panel-bg,/],
    ['src/renderer/agent-collab-hub.js', /--om-bg:\s*var\(--ag-custom-panel-bg,/],
    ['src/renderer/context-inspector.js', /--om-bg:\s*var\(--ag-custom-panel-bg,/],
    ['src/renderer/model-speed-compare.js', /--spd-canvas:\s*var\(--ag-custom-panel-bg,/],
    ['src/renderer/dashboard-grid.js', /background:\s*var\(--ag-panel-elevated,/],
    ['src/renderer/req-sort-dropdown.js', /background:\s*var\(--ag-panel-elevated,/],
    ['src/renderer/turn-branch.js', /--ag-panel-elevated,/]
  ];
  for (const [relPath, rx] of moduleChecks) {
    const src = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.match(src, rx, `${relPath} must derive surface tokens from host theme vars`);
  }
});

test('Issue #350: full-session-panel canvas palette adapts live to host theme tokens and preserves semantic viz colors', () => {
  const fspMod = require('../src/renderer/full-session-panel.js');
  const createFullSessionPanelController = fspMod.createFullSessionPanelController
    || globalThis.__AGFullSessionPanel?.createFullSessionPanelController;
  assert.equal(typeof createFullSessionPanelController, 'function', 'full-session-panel must expose createFullSessionPanelController');
  const hostVars = new Map();
  const listeners = new Map();
  let isLight = false;
  const hostEl = {
    style: {
      getPropertyValue: (k) => hostVars.get(k) || '',
      setProperty: (k, v) => hostVars.set(k, String(v)),
      removeProperty: (k) => hostVars.delete(k)
    }
  };
  const fakeRoot = { style: { getPropertyValue: () => '' }, querySelector: () => null, querySelectorAll: () => [] };
  const prevWin = global.window;
  global.window = {
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: (t) => listeners.delete(t)
  };
  try {
    const ctrl = createFullSessionPanelController({
      getShadowRoot: () => ({ querySelector: (sel) => (sel === '#fsp-root' ? fakeRoot : null), querySelectorAll: () => [] }),
      getHostEl: () => hostEl,
      isLightTheme: () => isLight
    });

    // 1. Slate dark theme tokens
    hostVars.set('--ag-panel-card', '#31343c');
    hostVars.set('--ag-panel-elevated', '#393c44');
    hostVars.set('--ag-host-fg', '#d8dee9');
    hostVars.set('--ag-host-fg-muted', '#a0a7b2');
    const slatePal = ctrl.getPalette();
    assert.equal(slatePal.cardBg, '#31343c');
    assert.equal(slatePal.tipBg, 'rgba(57,60,68,0.96)');
    assert.equal(slatePal.badgeBg, 'rgba(49,52,60,0.84)');
    assert.equal(slatePal.text, '#d8dee9');
    assert.equal(slatePal.sub, '#a0a7b2');
    // Semantic data-vis colors stay intact
    assert.equal(slatePal.b, '#5F8DE8');
    assert.equal(slatePal.t, '#3E9E8F');
    assert.equal(slatePal.out, '#3B87E8');

    // 2. Live switch to Warm Sepia light theme
    isLight = true;
    hostVars.set('--ag-panel-card', '#efe9e0');
    hostVars.set('--ag-panel-elevated', '#f9f6f1');
    hostVars.set('--ag-host-fg', '#3d3228');
    hostVars.set('--ag-host-fg-muted', '#6a5b4d');
    ctrl.refreshI18nAndTheme();
    const sepiaPal = ctrl.getPalette();
    assert.equal(sepiaPal.light, true);
    assert.equal(sepiaPal.cardBg, '#efe9e0');
    assert.equal(sepiaPal.tipBg, 'rgba(249,246,241,0.97)');
    assert.equal(sepiaPal.text, '#3d3228');
    assert.equal(sepiaPal.sub, '#6a5b4d');
    assert.equal(sepiaPal.out, '#2E74D6');
    ctrl.dispose();
  } finally {
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
});

test('Issue #350: real browser verifies #fsp-root computed surfaces in page & aux docks across live host themes and custom panelBg', async (t) => {
  const browserCandidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  const browserPath = browserCandidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const stylesCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head><meta charset="utf-8"><title>FSP Host Theme Surface Audit</title></head>
<body style="margin:0;">
<div id="ag-context-meter" data-theme="dark" data-dock="page"></div>
<script>
window.__stylesCss = ${JSON.stringify(stylesCss)};
const host = document.getElementById('ag-context-meter');
const sr = host.attachShadow({ mode: 'open' });
const st = document.createElement('style');
st.textContent = window.__stylesCss;
sr.appendChild(st);
const panel = document.createElement('div');
panel.id = 'panel';
panel.className = 'ag-panel';
panel.setAttribute('data-panel-docked', 'true');
panel.innerHTML = \`
  <div id="view-context">
    <div id="pane-ctx-session">
      <div id="fsp-root" class="fsp-root">
        <div id="fsp-topchrome" class="fsp-topchrome">
          <div id="fsp-pbar" class="fsp-pbar">
            <button class="fsp-pbtn" type="button">全景</button>
          </div>
          <div class="fsp-fb">
            <div class="fsp-qbox"><input class="fsp-q" type="text" value="search"></div>
          </div>
          <div class="fsp-guide"><span>guide</span></div>
        </div>
        <div id="fsp-stage" class="fsp-stage">
          <div id="fsp-grid" class="fsp-grid">
            <div class="fsp-card">
              <div class="fsp-h"><b>Token 与费用</b></div>
              <div class="fsp-bd">
                <span class="fsp-ok">OK</span><span class="fsp-wa">WARN</span><span class="fsp-bad">ERR</span><span class="fsp-est-tag">EST</span>
                <table class="fsp-tbl"><thead><tr><th>请求</th><th>费用</th></tr></thead><tbody><tr data-fsp-f="req:1"><td>R1</td><td>$0.05</td></tr></tbody></table>
              </div>
            </div>
          </div>
        </div>
        <div class="fsp-qpop fsp-on">popup</div>
      </div>
    </div>
    <button class="ctx-tab-btn active" type="button">tab</button>
    <input id="t-chk" type="checkbox">
    <div class="token-five-line-card">5L</div>
  </div>
\`;
sr.appendChild(panel);
window.__host = host;
window.__sr = sr;
window.state = { disposed: false };
window.activeDisposers = new Set();
window.el = (id) => sr.getElementById(id);
window.t = (k) => k;
</script>
<script src="/colors.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/colors.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(colorsSrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 41000 + Math.floor(Math.random() * 8000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue350-fsp-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,800', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP target must appear');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const evalJs = async (expression) => {
      const id = ++seq;
      const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      const res = await p;
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const ready = await evalJs('document.readyState === "complete" && typeof syncHostThemeSurfaceCssVars === "function"').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const parseRgba = (s) => {
      const m = String(s || '').match(/rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?/i);
      if (m) return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a: m[4] === undefined ? 1 : +m[4] };
      const cs = String(s || '').match(/color\(\s*srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+))?/i);
      if (cs) return { r: Math.round(+cs[1] * 255), g: Math.round(+cs[2] * 255), b: Math.round(+cs[3] * 255), a: cs[4] === undefined ? 1 : +cs[4] };
      return null;
    };
    const parseRgb = (s) => {
      const c = parseRgba(s);
      return c ? { r: c.r, g: c.g, b: c.b } : null;
    };
    const compositeOver = (fg, bg) => {
      if (!fg) return bg;
      const a = fg.a === undefined ? 1 : Math.max(0, Math.min(1, fg.a));
      if (a >= 0.999 || !bg) return { r: fg.r, g: fg.g, b: fg.b };
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a))
      };
    };
    const relLum = ({ r, g, b }) => {
      const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => {
      const l1 = relLum(a), l2 = relLum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const sampleAll = async () => {
      await new Promise((r) => setTimeout(r, 200));
      return evalJs(`(() => {
      const sr = window.__sr;
      const g = (sel) => {
        const el = sr.querySelector(sel);
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color, border: cs.borderColor };
      };
      return {
        pane: g('#pane-ctx-session'),
        root: g('#fsp-root'),
        chrome: g('#fsp-topchrome'),
        card: g('.fsp-card'),
        th: g('.fsp-tbl th'),
        input: g('.fsp-qbox'),
        pill: g('.fsp-pbtn'),
        pop: g('.fsp-qpop'),
        heading: g('.fsp-h b'),
        ok: g('.fsp-ok'),
        wa: g('.fsp-wa'),
        bad: g('.fsp-bad'),
        est: g('.fsp-est-tag'),
        tabActive: g('.ctx-tab-btn.active'),
        checkbox: g('#t-chk'),
        fiveLine: g('.token-five-line-card')
      };
    })()`);
    };

    // 1. Custom Slate Dark (#282c34) in BOTH data-dock="page" AND data-dock="aux"
    await evalJs(`(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      window.__host.setAttribute('data-theme', 'dark');
      applyHostThemeConfigSnapshot({
        ok: true,
        mode: 'dark',
        seedsDark: { background: '#282c34', foreground: '#d8dee9', primary: '#61afef' }
      });
    })()`);

    for (const dock of ['page', 'aux']) {
      await evalJs(`window.__host.setAttribute('data-dock', '${dock}')`);
      const s = await sampleAll();
      const paneRgb = parseRgb(s.pane.bg);
      const rootRgb = parseRgb(s.root.bg);
      const cardRgb = parseRgb(s.card.bg);
      const thRgb = parseRgb(s.th.bg);
      const inputRgb = parseRgb(s.input.bg);
      const chromeRgb = compositeOver(parseRgba(s.chrome.bg), paneRgb);
      const pillRgb = compositeOver(parseRgba(s.pill.bg), chromeRgb);
      const pillFgRgb = parseRgb(s.pill.color);
      const popRgb = parseRgb(s.pop.bg);
      const fgRgb = parseRgb(s.heading.color);

      // Host pane, #fsp-root canvas & .fsp-card all follow live Slate Dark host theme (#282c34) in both page & aux docks
      assert.deepEqual(paneRgb, { r: 40, g: 44, b: 52 }, `Slate ${dock} #pane-ctx-session must be #282c34`);
      assert.deepEqual(rootRgb, { r: 40, g: 44, b: 52 }, `Slate ${dock} #fsp-root must follow host canvas #282c34: ${s.root.bg}`);
      assert.notDeepEqual(cardRgb, { r: 21, g: 21, b: 23 }, `Slate ${dock} .fsp-card must adapt to Slate host theme instead of obsidian #151517: ${s.card.bg}`);
      assert.ok(cardRgb.b > cardRgb.r && relLum(cardRgb) > relLum(rootRgb), `Slate ${dock} .fsp-card must preserve cool slate hue and lift over canvas: ${s.card.bg}`);
      assert.ok(relLum(inputRgb) < 0.08, `Slate ${dock} search bar must stay dark: ${s.input.bg}`);
      assert.ok(relLum(popRgb) > relLum(cardRgb), `Slate ${dock} popup must lift cleanly over dark card: ${s.pop.bg}`);
      assert.ok(ratio(fgRgb, cardRgb) >= 4.5, `Slate ${dock} card text contrast >= 4.5`);
      assert.ok(ratio(fgRgb, inputRgb) >= 4.5, `Slate ${dock} input text contrast >= 4.5`);
      assert.ok(ratio(pillFgRgb, pillRgb) >= 4.5, `Slate ${dock} pill text contrast >= 4.5`);
    }

    // 2. Live switch to Custom Warm Sepia Light (#f5efe6)
    await evalJs(`(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      window.__host.setAttribute('data-theme', 'light');
      window.__host.setAttribute('data-dock', 'page');
      applyHostThemeConfigSnapshot({
        ok: true,
        mode: 'light',
        seedsLight: { background: '#f5efe6', foreground: '#3d3228', primary: '#b45309' }
      });
      syncHostThemeSurfaceCssVars(true);
    })()`);
    const sepia = await sampleAll();
    const sepiaPane = parseRgb(sepia.pane.bg);
    const sepiaRoot = parseRgb(sepia.root.bg);
    const sepiaCard = parseRgb(sepia.card.bg);
    const sepiaFg = parseRgb(sepia.heading.color);
    assert.deepEqual(sepiaPane, { r: 245, g: 239, b: 230 }, `Warm sepia #pane-ctx-session must be #f5efe6: ${sepia.pane.bg}`);
    assert.deepEqual(sepiaRoot, { r: 245, g: 239, b: 230 }, `Warm sepia page #fsp-root must follow host canvas #f5efe6: ${sepia.root.bg}`);
    assert.notDeepEqual(sepiaCard, { r: 252, g: 252, b: 253 }, `Warm sepia .fsp-card must preserve warm tone instead of cold white #FCFCFD: ${sepia.card.bg}`);
    assert.ok(sepiaCard.r > sepiaCard.b && sepiaCard.r >= 225, `Warm sepia .fsp-card must stay warm-tinted: ${sepia.card.bg}`);
    assert.ok(ratio(sepiaFg, sepiaCard) >= 4.5, 'Warm sepia card text contrast >= 4.5');

    // 2b. Aux-dock dynbg-active under Warm Sepia light keeps #fsp-root transparent and topchrome light frosted
    await evalJs(`(() => {
      document.documentElement.classList.add('ag-dynbg-active');
      window.__host.setAttribute('data-dock', 'aux');
      window.__host.setAttribute('data-dynbg-active', 'true');
    })()`);
    const sepiaDyn = await sampleAll();
    const sepiaDynCard = parseRgb(sepiaDyn.card.bg);
    const sepiaDynChrome = parseRgb(sepiaDyn.chrome.bg);
    assert.equal(sepiaDyn.root.bg, 'rgba(0, 0, 0, 0)', `Light dynbg #fsp-root must be transparent: ${sepiaDyn.root.bg}`);
    assert.ok(sepiaDynCard.r > sepiaDynCard.b && sepiaDynCard.r >= 225, `Warm sepia dynbg card must stay warm-tinted, not cold white: ${sepiaDyn.card.bg}`);
    assert.ok(sepiaDynChrome.r > sepiaDynChrome.b && sepiaDynChrome.r >= 225, `Warm sepia dynbg topchrome must stay warm-tinted: ${sepiaDyn.chrome.bg}`);
    await evalJs(`(() => {
      document.documentElement.classList.remove('ag-dynbg-active');
      window.__host.removeAttribute('data-dynbg-active');
      window.__host.setAttribute('data-dock', 'page');
    })()`);

    // 3. Cross-tone custom panelBg override (dark navy #1e293b while host is light)
    await evalJs(`setCustomColor('panelBg', '#1e293b')`);
    const crossDark = await sampleAll();
    const crossDarkCard = parseRgb(crossDark.card.bg);
    assert.deepEqual(parseRgb(crossDark.pane.bg), { r: 30, g: 41, b: 59 }, 'Cross-tone dark panelBg must override light host pane');
    assert.deepEqual(parseRgb(crossDark.root.bg), { r: 30, g: 41, b: 59 }, 'Cross-tone dark panelBg must override light host #fsp-root canvas');
    assert.notDeepEqual(crossDarkCard, { r: 21, g: 21, b: 23 }, `Cross-tone dark card must derive from navy #1e293b instead of obsidian #151517: ${crossDark.card.bg}`);
    assert.ok(crossDarkCard.b > crossDarkCard.r && relLum(crossDarkCard) < 0.15, `Cross-tone dark card must stay navy dark: ${crossDark.card.bg}`);
    assert.ok(ratio(parseRgb(crossDark.heading.color), crossDarkCard) >= 4.5, 'Cross-tone dark contrast >= 4.5');
    // Soft Ink --ag-viz-* semantic statuses must use dark-surface tokens on dark panelBg (not light #2F7A40/#946014/#C53030)
    assert.ok(ratio(parseRgb(crossDark.ok.color), crossDarkCard) >= 4.5, `Cross-tone dark .fsp-ok contrast >= 4.5 (${crossDark.ok.color} on ${crossDark.card.bg})`);
    assert.ok(ratio(parseRgb(crossDark.wa.color), crossDarkCard) >= 4.5, `Cross-tone dark .fsp-wa contrast >= 4.5 (${crossDark.wa.color} on ${crossDark.card.bg})`);
    assert.ok(ratio(parseRgb(crossDark.bad.color), crossDarkCard) >= 4.5, `Cross-tone dark .fsp-bad contrast >= 4.5 (${crossDark.bad.color} on ${crossDark.card.bg})`);
    assert.ok(relLum(parseRgb(crossDark.tabActive.bg)) < 0.25, `Cross-tone dark .ctx-tab-btn.active must stay dark: ${crossDark.tabActive.bg}`);
    assert.ok(relLum(parseRgb(crossDark.checkbox.bg)) < 0.25, `Cross-tone dark checkbox must stay dark: ${crossDark.checkbox.bg}`);
    assert.ok(relLum(parseRgb(crossDark.fiveLine.bg)) < 0.25, `Cross-tone dark .token-five-line-card must stay dark: ${crossDark.fiveLine.bg}`);

    // 3b. Cross-tone dark panelBg under aux dynbg-active must stay dark (never white-on-white!)
    await evalJs(`(() => {
      document.documentElement.classList.add('ag-dynbg-active');
      window.__host.setAttribute('data-dock', 'aux');
      window.__host.setAttribute('data-dynbg-active', 'true');
    })()`);
    const crossDarkDyn = await sampleAll();
    const crossDarkDynCard = parseRgb(crossDarkDyn.card.bg);
    assert.ok(relLum(crossDarkDynCard) < 0.18, `Cross-tone dark dynbg card must remain dark, not white: ${crossDarkDyn.card.bg}`);
    assert.ok(ratio(parseRgb(crossDarkDyn.heading.color), crossDarkDynCard) >= 4.5, `Cross-tone dark dynbg text contrast >= 4.5 (${crossDarkDyn.heading.color} on ${crossDarkDyn.card.bg})`);
    await evalJs(`(() => {
      document.documentElement.classList.remove('ag-dynbg-active');
      window.__host.removeAttribute('data-dynbg-active');
      window.__host.setAttribute('data-dock', 'page');
    })()`);

    // 4. Clearing custom panelBg restores Warm Sepia host pane & warm-tinted #fsp-root immediately
    await evalJs(`setCustomColor('panelBg', '')`);
    const restored = await sampleAll();
    const restoredCard = parseRgb(restored.card.bg);
    assert.deepEqual(parseRgb(restored.pane.bg), { r: 245, g: 239, b: 230 }, 'Clearing panelBg must restore host theme on pane');
    assert.ok(restoredCard.r > restoredCard.b && restoredCard.r >= 225, `Clearing panelBg must restore warm sepia card: ${restored.card.bg}`);

    // 5. Cross-tone custom light panelBg (#faf4e8) on a dark host
    await evalJs(`(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      window.__host.setAttribute('data-theme', 'dark');
      setCustomColor('panelBg', '#faf4e8');
    })()`);
    const crossLight = await sampleAll();
    const crossLightCard = parseRgb(crossLight.card.bg);
    assert.deepEqual(parseRgb(crossLight.pane.bg), { r: 250, g: 244, b: 232 }, 'Cross-tone light panelBg must override dark host pane');
    assert.deepEqual(parseRgb(crossLight.root.bg), { r: 250, g: 244, b: 232 }, 'Cross-tone light panelBg must override dark host #fsp-root canvas');
    assert.ok(crossLightCard.r > crossLightCard.b && relLum(crossLightCard) > 0.7, `Cross-tone light card must stay warm light: ${crossLight.card.bg}`);
    assert.ok(ratio(parseRgb(crossLight.heading.color), crossLightCard) >= 4.5, 'Cross-tone light contrast >= 4.5');

    // 6. Stock dark (#181818) & stock light (#ffffff) fallbacks keep readable layered surfaces
    await evalJs(`(() => {
      setCustomColor('panelBg', '');
      applyHostThemeConfigSnapshot({ ok: true, seedsDark: {}, seedsLight: {} });
      document.documentElement.style.setProperty('--background', '#181818');
      document.documentElement.setAttribute('data-theme', 'dark');
      window.__host.setAttribute('data-theme', 'dark');
      syncHostThemeSurfaceCssVars(false);
    })()`);
    const stockDark = await sampleAll();
    assert.deepEqual(parseRgb(stockDark.pane.bg), { r: 24, g: 24, b: 24 }, 'Stock dark host pane must be #181818');
    assert.deepEqual(parseRgb(stockDark.card.bg), { r: 21, g: 21, b: 23 }, 'Stock dark #fsp-root card must be #151517');
    assert.ok(ratio(parseRgb(stockDark.heading.color), parseRgb(stockDark.card.bg)) >= 4.5, 'Stock dark contrast >= 4.5');

    await evalJs(`(() => {
      document.documentElement.style.setProperty('--background', '#ffffff');
      document.documentElement.setAttribute('data-theme', 'light');
      window.__host.setAttribute('data-theme', 'light');
      syncHostThemeSurfaceCssVars(true);
    })()`);
    const stockLight = await sampleAll();
    assert.deepEqual(parseRgb(stockLight.pane.bg), { r: 255, g: 255, b: 255 }, 'Stock light host pane must be #ffffff');
    assert.deepEqual(parseRgb(stockLight.card.bg), { r: 252, g: 252, b: 253 }, 'Stock light #fsp-root card must be #FCFCFD');
    assert.ok(ratio(parseRgb(stockLight.heading.color), parseRgb(stockLight.card.bg)) >= 4.5, 'Stock light contrast >= 4.5');
  } finally {
    await close();
  }
});

test('Issue #350: isLightWorkspaceThemeNow prioritizes data-panel-tone over data-theme', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const start = mainSrc.indexOf('function isLightWorkspaceThemeNow()');
  const end = mainSrc.indexOf('\n  }', start) + 4;
  assert.ok(start > 0 && end > start, 'main.js must define isLightWorkspaceThemeNow');
  const attrs = new Map();
  const sb = { host: { getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null) } };
  vm.createContext(sb);
  const fn = vm.runInContext(mainSrc.slice(start, end) + '\n isLightWorkspaceThemeNow', sb);
  attrs.set('data-theme', 'light');
  assert.equal(fn(), true);
  attrs.set('data-panel-tone', 'dark');
  assert.equal(fn(), false, 'dark panelBg on light host must resolve as dark workspace tone');
  attrs.set('data-theme', 'dark');
  attrs.set('data-panel-tone', 'light');
  assert.equal(fn(), true, 'light panelBg on dark host must resolve as light workspace tone');
  attrs.delete('data-panel-tone');
  assert.equal(fn(), false);

  // Verify plan-page-redesign, model-usage, and profile requests-table route through isLightWorkspaceThemeNow()
  assert.match(mainSrc, /getTheme:\s*\(\)\s*=>\s*\(isLightWorkspaceThemeNow\(\)\s*\?\s*'light'\s*:\s*'dark'\)/);
  assert.match(mainSrc, /const isLightTone = isLightWorkspaceThemeNow\(\);/);
  assert.match(mainSrc, /const resolveCurrentTheme = \(\)\s*=>\s*\(isLightWorkspaceThemeNow\(\)\s*\?\s*'light'\s*:\s*'dark'\);/);

  // Verify plan-page-redesign uses host surface tokens and cross-tone guards
  const planSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'plan-page-redesign.js'), 'utf8');
  assert.match(planSrc, /--ag-pt-bg-card:\s*var\(--ag-panel-card,\s*var\(--ag-host-card,\s*#161618\)\)/);
  assert.match(planSrc, /--ag-pt-bg-elev:\s*var\(--ag-panel-elevated,\s*var\(--ag-host-surface-elevated,\s*#1e1e20\)\)/);
  assert.match(planSrc, /:host\(\[data-theme="light"\]:not\(\[data-panel-tone="dark"\]\)\)/);

  // Verify context-inspector cross-tone light guard
  const ctxInspSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-inspector.js'), 'utf8');
  assert.ok(
    ctxInspSrc.includes('.om-ctx-scroll[data-theme=light]:not([data-panel-tone=dark]),.om-ctx-scroll[data-panel-tone=light]'),
    'context-inspector.js must guard light selector against data-panel-tone=dark'
  );
});

test('Issue #350: universal solveContrastColor guarantees WCAG AA across 6 training + 8 holdout external themes without theme hardcoding', async () => {
  const { sb, hostStyle, rootStyle, setHostThemeResponse } = loadColorsHelpers();
  const themes14 = [
    // 6 training set
    { id: 'stock-dark', light: false, bg: '#181818', card: '#1f1f24', fg: '#ececef', accent: '#60a5fa' },
    { id: 'stock-light', light: true, bg: '#ffffff', card: '#f4f4f5', fg: '#18181b', accent: '#2563eb' },
    { id: 'nord-slate', light: false, bg: '#2e3440', card: '#3b4252', fg: '#d8dee9', accent: '#88c0d0', border: '#4c566a88' },
    { id: 'solarized-light', light: true, bg: '#fdf6e3', card: '#eee8d5', fg: '#586e75', accent: '#268bd2' },
    { id: 'solarized-dark', light: false, bg: '#002b36', card: '#073642', fg: '#93a1a1', accent: '#2aa198' },
    { id: 'custom-panel', light: false, bg: '#181818', panelBg: '#2b3648', fg: '#e2e8f0', accent: '#38bdf8' },
    // 8 holdout validation set (external plugin themes)
    { id: 'oled-neon', light: false, bg: '#000000', card: '#080808', fg: '#e5e7eb', accent: '#00f5d4' },
    { id: 'haze-mid-slate', light: false, bg: '#3b4252', card: '#4c566a', fg: '#e5e9f0', accent: '#81a1c1' },
    { id: 'dracula', light: false, bg: '#282a36', card: '#44475a', fg: '#f8f8f2', accent: '#ff79c6' },
    { id: 'gruvbox', light: false, bg: '#282828', card: '#3c3836', fg: '#ebdbb2', accent: '#fabd2f' },
    { id: 'catppuccin-latte', light: true, bg: '#eff1f5', card: '#dce0e8', fg: '#4c4f69', accent: '#179299' },
    { id: 'morandi-sage', light: true, bg: '#e8efe9', card: '#d8e4da', fg: '#2b3a2e', accent: '#7fa987' },
    { id: 'white-neon-yellow', light: true, bg: '#ffffff', card: '#f3f4f6', fg: '#111827', accent: '#facc15' },
    { id: 'vintage-crimson', light: false, bg: '#1a0d12', card: '#2d161e', fg: '#fce7f3', accent: '#f43f5e' }
  ];

  for (const th of themes14) {
    sb.setCustomColor('panelBg', th.panelBg || '');
    rootStyle.set('--background', th.bg);
    rootStyle.set('--foreground', th.fg);
    rootStyle.set('--primary', th.accent);
    setHostThemeResponse({
      ok: true,
      mode: th.light ? 'light' : 'dark',
      accentDark: th.light ? null : th.accent,
      accentLight: th.light ? th.accent : null,
      seedsDark: th.light ? {} : { background: th.bg, card: th.card || null, foreground: th.fg, primary: th.accent, border: th.border || null },
      seedsLight: th.light ? { background: th.bg, card: th.card || null, foreground: th.fg, primary: th.accent, border: th.border || null } : {}
    });
    await sb.refreshHostAccentFromConfigBridge();
    sb.syncHostThemeSurfaceCssVars(th.light);
    sb.syncHostAccentCssVar({ force: true });

    const bg = hostStyle.get('--ag-custom-panel-bg') || hostStyle.get('--ag-host-bg');
    const card = hostStyle.get('--ag-host-card');
    const popover = hostStyle.get('--ag-panel-popover-bg');
    const rowBg = hostStyle.get('--ag-panel-row-bg');
    const surfaces = [bg, card, popover, rowBg].filter(Boolean);
    assert.ok(popover && rowBg, `${th.id} must emit --ag-panel-popover-bg and --ag-panel-row-bg`);

    for (const tokenKey of ['--ag-host-fg', '--ag-host-fg-secondary', '--ag-host-fg-muted', '--ag-host-placeholder']) {
      const color = hostStyle.get(tokenKey);
      assert.ok(color, `${th.id} missing ${tokenKey}`);
      for (const s of surfaces) {
        assert.ok(sb.computeContrastRatio(color, s) >= 4.5, `${th.id} ${tokenKey} (${color}) on ${s} must be >= 4.5:1`);
      }
    }
    const ctrlBorder = hostStyle.get('--ag-host-control-border');
    const accentBorder = hostStyle.get('--ag-host-accent-border');
    const accentSoft = hostStyle.get('--ag-host-accent-soft-bg');
    const accentOnSoft = hostStyle.get('--ag-host-accent-on-soft');
    assert.ok(accentSoft && accentOnSoft && ctrlBorder && accentBorder, `${th.id} missing adaptive accent/control tokens`);
    for (const s of surfaces) {
      assert.ok(sb.computeContrastRatio(ctrlBorder, s) >= 3.0, `${th.id} control border on ${s} >= 3.0:1`);
      assert.ok(sb.computeContrastRatio(accentBorder, s) >= 3.0, `${th.id} accent border on ${s} >= 3.0:1`);
    }
    assert.ok(sb.computeContrastRatio(accentOnSoft, accentSoft) >= 4.5, `${th.id} accentOnSoft on accentSoft >= 4.5:1`);
    // Document root must mirror accent tokens for Light DOM popovers and fullpages
    assert.equal(rootStyle.get('--ag-host-accent-soft-bg'), accentSoft, `${th.id} mirrors --ag-host-accent-soft-bg to documentElement`);
    assert.equal(rootStyle.get('--ag-panel-popover-bg'), popover, `${th.id} mirrors --ag-panel-popover-bg to documentElement`);
  }
  sb.setCustomColor('panelBg', '');
});

test('Issue #350 follow-up: model-speed-compare, heatmap and usage-billing consume popover/control tokens with light specificity, bumped style versions and clean fallbacks', () => {
  const rootDir = path.join(__dirname, '..');
  const spdSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/model-speed-compare.js'), 'utf8');
  const hmSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/heatmap.js'), 'utf8');
  const ubSrc = fs.readFileSync(path.join(rootDir, 'src/renderer/usage-billing-center.js'), 'utf8');

  // Style versions bumped so live hot-injection refreshes cached <style> nodes
  assert.doesNotMatch(spdSrc, /const STYLE_VERSION = '3\.1\.0';/, 'model-speed-compare STYLE_VERSION must be bumped');
  assert.doesNotMatch(hmSrc, /const OM_PROFILE_HM_STYLE_VER = 'v1\.0\.72-custom-pickers-neutral-crosshair';/, 'heatmap OM_PROFILE_HM_STYLE_VER must be bumped');

  // model-speed-compare floating menu & picker tokens + light specificity + AA fallbacks + ui-feedback-compatible focus rules
  assert.match(spdSrc, /\.ag-spd-floating-menu\s*\{[^}]*background:\s*var\(--ag-panel-popover-bg,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s*\{[^}]*background:\s*var\(--ag-panel-popover-bg,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-ts-check\s*\{[^}]*#047857/);
  assert.match(spdSrc, /\.ag-spd-picker-search::placeholder\s*\{[^}]*color:\s*var\(--ag-host-placeholder,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-spd-picker-search::placeholder\s*\{[^}]*#575d6b/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-spd-picker-head-hint,[\s\S]*?\{[^}]*#525866/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\s+\.ag-spd-picker-search:focus-visible\s*\{[^}]*border-color:\s*var\(--ag-host-fg,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-spd-picker-search:focus-visible\s*\{[^}]*border-color:\s*var\(--ag-host-fg,\s*#18181b\)/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\s+button\.ag-spd-picker-mini-btn:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--ag-host-accent-border,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\s+button\.ag-spd-tier-pill:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--ag-host-accent-border,/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-spd-tier-pill\[aria-pressed="true"\]\s*\{[^}]*border-color:\s*var\(--ag-host-accent-border,\s*#059669\)/);
  assert.match(spdSrc, /\.ag-spd-floating-menu\[data-theme="light"\]\s+\.ag-spd-tier-pill\.is-zero\[aria-pressed="true"\]\s*\{[^}]*color:\s*var\(--ag-host-accent-on-soft,\s*#065f46\)/);
  const pickerMiniBlock = spdSrc.match(/\.ag-spd-picker-mini-btn\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(pickerMiniBlock, '.ag-spd-picker-mini-btn CSS block must exist');
  assert.doesNotMatch(pickerMiniBlock, /opacity:\s*0\./, '.ag-spd-picker-mini-btn must not dim text with bare opacity');
  const tierCountBlock = spdSrc.match(/\.ag-spd-tier-count\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(tierCountBlock, '.ag-spd-tier-count CSS block must exist');
  assert.doesNotMatch(tierCountBlock, /opacity:\s*0\./, '.ag-spd-tier-count must not dim text with bare opacity');

  // heatmap adjacent segmented controls unified to 999px pills without bare opacity + themed popover vars preserving hover/active hierarchy
  assert.match(hmSrc, /--om-hm-popover-bg:\s*var\(--ag-panel-popover-bg,\s*#18191D\)/);
  assert.match(hmSrc, /--om-hm-popover-bg:\s*var\(--ag-panel-popover-bg,\s*#ffffff\)/);
  assert.match(hmSrc, /--om-hm-popover-item-hover:\s*color-mix\(in srgb,\s*var\(--ag-host-fg,\s*#ffffff\)\s*7%,\s*transparent\)/);
  assert.match(hmSrc, /--om-hm-popover-item-active-bg:\s*color-mix\(in srgb,\s*var\(--ag-host-fg,\s*#ffffff\)\s*13%,\s*transparent\)/);
  assert.match(hmSrc, /--om-hm-popover-item-active-border:\s*color-mix\(in srgb,\s*var\(--ag-host-control-border,/);
  const subPillsBlock = hmSrc.match(/\.om-v-subbar-pills\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(subPillsBlock, '.om-v-subbar-pills CSS block must exist');
  assert.match(subPillsBlock, /border-radius:\s*999px/, '.om-v-subbar-pills must match adjacent .om-hm-ranges 999px capsule radius');
  const subBtnBlock = hmSrc.match(/\.om-v-subbar-btn\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(subBtnBlock, '.om-v-subbar-btn CSS block must exist');
  assert.match(subBtnBlock, /border-radius:\s*999px/, '.om-v-subbar-btn must match adjacent .om-hm-range-btn 999px radius');
  assert.doesNotMatch(subBtnBlock, /opacity:\s*0\./, '.om-v-subbar-btn must use --om-hm-muted instead of bare opacity');

  // usage-billing-center dropdown popover & isolated --menu-hover consume #350 surface tokens without altering page-canvas --hover
  assert.match(ubSrc, /--menu:var\(--ag-panel-popover-bg,#252528\)/);
  assert.match(ubSrc, /--menu:var\(--ag-panel-popover-bg,#FFFFFF\)/);
  assert.match(ubSrc, /--menu-bd:var\(--ag-host-control-border,/);
  assert.match(ubSrc, /--menu-hover:var\(--ag-panel-row-bg,/);
  assert.match(ubSrc, /--hover:rgba\(255,255,255,\.06\)/);
  assert.match(ubSrc, /\.ub \.dd-opt:hover\s*\{background:var\(--menu-hover\)\}/);
  assert.match(ubSrc, /\.ub \.dd-opt:focus-visible\s*\{outline:none;background:var\(--menu-hover\)\}/);
});
