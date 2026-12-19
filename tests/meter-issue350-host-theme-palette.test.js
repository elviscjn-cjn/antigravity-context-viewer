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
