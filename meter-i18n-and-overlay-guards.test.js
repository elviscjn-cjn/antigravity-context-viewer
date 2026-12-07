const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = __dirname;

function loadI18nContext() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const injected = i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles));
  const ctx = vm.createContext({
    console,
    Intl,
    URL,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    String,
    Number,
    Boolean,
    globalThis: null,
    window: null
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(injected + '\nglobalThis.__EXPORTS__ = { PANEL_LANGUAGES, PANEL_I18N, t, tForLang, normalizePanelLanguage };', ctx);
  return { ctx, bundles, exports: ctx.__EXPORTS__ };
}

test('精简模式隐藏侧栏入口时切语言仍立即更新个人用量主页语言', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  assert.match(src, /function syncMount\(nextLang\)/, '应存在 syncMount');
  const syncMountBlock = src.slice(src.indexOf('function syncMount(nextLang)'), src.indexOf('function syncMount(nextLang)') + 1200);
  const langUpdateIdx = syncMountBlock.indexOf('lang = resolvedNextLang');
  const hiddenBranchIdx = syncMountBlock.indexOf('if (sidebarNavEntryHidden)');
  assert.ok(langUpdateIdx > 0, 'syncMount 必须同步更新内部 lang');
  assert.ok(hiddenBranchIdx > 0, 'syncMount 仍应处理 sidebarNavEntryHidden');
  assert.ok(langUpdateIdx < hiddenBranchIdx, '更新 lang 必须在 sidebarNavEntryHidden 提前返回之前执行');
  assert.match(syncMountBlock, /pageCtrl\.setFilters\(\{\s*lang\s*\}\)/, '隐藏侧栏入口时仍须调用 pageCtrl.setFilters({ lang })');
});

test('语言弹窗与全部插件浮层包含 no-drag 保护、关闭按钮 >=32px 且拖选不误关', () => {
  const saSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  assert.match(saSrc, /\.sa-language-dialog[\s\S]*?-webkit-app-region:\s*no-drag/, '语言弹窗必须设置 no-drag');
  assert.match(saSrc, /\.sa-language-head\s+button[\s\S]*?width:\s*32px[\s\S]*?height:\s*32px/, '关闭按钮尺寸至少 32x32');
  assert.match(saSrc, /pointerdown[\s\S]{0,600}Outside/i, '须记录 pointerdown 位置，避免内部拖选文字到外部松开误关');
  const overlayFiles = [
    'src/renderer/insights-and-views.js',
    'src/renderer/session-export.js',
    'src/renderer/context-menu-hub.js',
    'src/renderer/turn-branch.js',
    'src/renderer/plan-page-redesign.js',
    'src/renderer/model-speed-compare.js',
    'src/renderer/status-pill.js',
    'src/renderer/compact-right-pane.js'
  ];
  for (const rel of overlayFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(content, /-webkit-app-region:\s*no-drag/, `${rel} 的浮层/菜单必须声明 no-drag`);
  }
});

test('侧栏窄布局与收起/悬停滑出态独立判断并在宿主重建节点后重绑观察器', () => {
  const saSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  assert.match(saSrc, /function detectSidebarCollapsed\(/, '必须独立拆分 detectSidebarCollapsed');
  assert.match(saSrc, /data-peek-surface="open"/, '必须识别宿主悬停滑出态 data-peek-surface="open"');
  assert.match(saSrc, /data-sidebar-closed="true"/, '必须识别宿主收起态 data-sidebar-closed="true"');
  assert.match(saSrc, /function shouldAvatarOpenMenu\(/, '必须区分点头像开菜单与开个人主页');
  assert.match(saSrc, /sidebarStateObserver/, '必须监听宿主侧栏状态属性变化并在重建后重绑');
});

test('20 语言词典完整性、无中文残留及客户端汉化跳过插件节点门禁', () => {
  const { bundles, exports: exp } = loadI18nContext();
  const langs17 = Object.keys(bundles).sort();
  assert.equal(langs17.length, 17, '应有 17 个扩展语言 JSON 文件（共 20 种语言）');

  const panelKeys = Object.keys(exp.PANEL_I18N);
  const allowedEmptyKeys = new Set([
    'quota.board.geminiSub',
    'quota.board.sharedSub',
    'quota.board.extraSub'
  ]);
  const allowedCjkKeys = new Set([
    'settings.statusPill.langZh',
    'settingsExtra.statusPillLangZh'
  ]);

  for (const lang of langs17) {
    const dict = bundles[lang];
    const missing = [];
    const cjkLeaks = [];
    for (const k of panelKeys) {
      if (!Object.prototype.hasOwnProperty.call(dict, k)) {
        missing.push(k);
        continue;
      }
      const val = dict[k];
      if (typeof val !== 'string') {
        missing.push(`${k}(non-string)`);
        continue;
      }
      if (!val.trim() && !allowedEmptyKeys.has(k)) {
        missing.push(`${k}(empty)`);
      }
      if (lang !== 'ja' && !allowedCjkKeys.has(k) && /[\u4e00-\u9fff]/.test(val)) {
        cjkLeaks.push(`${k}=${val}`);
      }
    }
    assert.deepEqual(missing, [], `${lang}.json 缺少或为空的键: ${missing.slice(0, 10).join(', ')}`);
    assert.deepEqual(cjkLeaks, [], `${lang}.json 存在中文残留: ${cjkLeaks.slice(0, 10).join(', ')}`);
  }

  // 校验 sidecar-i18n.json 覆盖全部 20 语言与 sidecar-ui.html data-i18n 键
  const sidecarI18nPath = path.join(ROOT, 'sidecars', 'panel', 'sidecar-i18n.json');
  assert.ok(fs.existsSync(sidecarI18nPath), '构建后必须生成 sidecars/panel/sidecar-i18n.json');
  const sidecarDicts = JSON.parse(fs.readFileSync(sidecarI18nPath, 'utf8'));
  const all20 = ['zh-CN', 'zh-TW', 'en', ...langs17];
  const sidecarHtml = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.html'), 'utf8');
  const htmlKeys = [...sidecarHtml.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map(m => m[1]);
  assert.ok(htmlKeys.length >= 15, 'sidecar-ui.html 应标注完整 data-i18n 键');
  for (const lang of all20) {
    assert.ok(sidecarDicts[lang], `sidecar-i18n.json 缺少语言 ${lang}`);
    for (const hk of htmlKeys) {
      assert.ok(sidecarDicts[lang][hk], `sidecar-i18n.json[${lang}] 缺少 ${hk}`);
    }
  }

  // 校验客户端汉化跳过全部插件容器（包括底栏 composer-status-bar 与悬浮卡片）
  for (const rtRel of ['i18n/i18n-runtime.js', 'src/i18n/i18n-runtime.js']) {
    const rtSrc = fs.readFileSync(path.join(ROOT, rtRel), 'utf8');
    assert.match(rtSrc, /['"]composer-status-bar['"]/, `${rtRel} 必须保护 composer-status-bar`);
    assert.match(rtSrc, /['"]ag-sidebar-quota-portal-host['"]/, `${rtRel} 必须保护 ag-sidebar-quota-portal-host`);
    assert.match(rtSrc, /PLUGIN_OWNED_ID_PREFIX_RE/, `${rtRel} 必须包含插件 ID 前缀保护规则`);
  }

  // 校验 template.html 新增关键展示节点全部带有 data-i18n
  const tpl = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  for (const reqKey of [
    'composer.card.cacheRw',
    'composer.card.contextUsage',
    'composer.card.contextRemain',
    'dock.auxTier.narrow',
    'cockpit.ctrl.col6',
    'cockpit.ctrl.col12',
    'cockpit.ctrl.heightStd',
    'tpl.planPrefsTitle'
  ]) {
    assert.ok(tpl.includes(`data-i18n="${reqKey}"`), `template.html 必须为 ${reqKey} 绑定 data-i18n`);
  }
});

test('设置搜索覆盖自定义回复指令及全部 20 语言并保持高亮互斥', () => {
  const { exports: exp } = loadI18nContext();
  const csMod = require(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'));
  const all20 = exp.PANEL_LANGUAGES.map(x => x.code);
  assert.equal(all20.length, 20);

  for (const lang of all20) {
    const idx = csMod.buildPluginSettingsSearchIndex({
      t: (k) => exp.tForLang(lang, k),
      lang,
      capabilities: { toolsAvailable: true, profileHomeEnabled: true }
    });
    const pi = idx.find(x => x.id === 'host.personalInstructions');
    assert.ok(pi, `${lang} 下搜索索引必须包含 host.personalInstructions`);
    assert.ok(pi.label && pi.label !== 'personalInstructions.title', `${lang} 下自定义回复指令必须有本地化标题`);
    const hits = csMod.matchPluginSettingsSearch(idx, pi.label);
    assert.ok(hits.some(h => h.id === 'host.personalInstructions'), `${lang} 下按本地标题搜索必须命中 host.personalInstructions`);
  }

  const hsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'host-settings.js'), 'utf8');
  assert.match(hsSrc, /targetPage === 'host-native'/, 'host-settings.js 必须支持跳转到宿主原生页内的自定义回复指令');
  assert.match(hsSrc, /clearShortcutTargetHighlight\(\);\s*clearSearchFocusHighlight\(\);/, '搜索聚焦高亮必须先清除旧高亮确保不叠加');
});
