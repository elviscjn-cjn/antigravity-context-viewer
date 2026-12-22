'use strict';
/**
 * 21 国圆形矢量国旗 + 语种双语名 3D 景深滚轮 UI 专项测试：
 * 1. 验证 plan-page-redesign.js 21 种语言精确映射与 SVG 细节（含 DE/RU/IN/TH/NO 等专项校验），零系统 Emoji、零外链；
 * 2. 验证 sidebar-account.js 在独立无 AGPlanPageRedesign 依赖环境下仍 100% 渲染 21 国圆形矢量国旗；
 * 3. 真 Chromium E2E：验证快捷切号菜单原地展开 3D 景深滚轮（零旧模态 dialog）、21 面 SVG 完整、
 *    3D 景深模糊缩放参数、鼠标 wheel 滚轮惯性滑动、指针拖拽不误关、点击非中心行吸附居中再点中心行或底部胶囊切换语言、
 *    语系分组胶囊过滤、返回按钮切回账号列表，以及主设置页语言触发器与 3D 国旗滚轮联动。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

const EXPECTED_LANG_FLAG_PAIRS = [
  ['zh-CN', 'CN'],
  ['zh-TW', 'HKTWMO'],
  ['en', 'US'],
  ['ja', 'JP'],
  ['ko', 'KR'],
  ['es', 'ES'],
  ['fr', 'FR'],
  ['de', 'DE'],
  ['pt-BR', 'BR'],
  ['it', 'IT'],
  ['ru', 'RU'],
  ['uk', 'UA'],
  ['ar', 'SA'],
  ['hi', 'IN'],
  ['id', 'ID'],
  ['vi', 'VN'],
  ['th', 'TH'],
  ['tr', 'TR'],
  ['nl', 'NL'],
  ['pl', 'PL'],
  ['nb-NO', 'NO']
];

const REGIONAL_EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}]/u;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

test('1. 21 种面板语言精准映射纯矢量圆形 SVG 国旗（含 DE/RU/IN/TH/NO 细节与零 Emoji）', () => {
  const redesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));
  assert.equal(typeof redesign.renderLanguageFlagSvg, 'function');
  assert.equal(typeof redesign.resolveLanguageFlagCode, 'function');
  assert.equal(Object.keys(redesign.LANGUAGE_FLAG_CODE_MAP).length, 21);

  for (const [langCode, expectedFlag] of EXPECTED_LANG_FLAG_PAIRS) {
    assert.equal(redesign.resolveLanguageFlagCode(langCode), expectedFlag, `${langCode} 应映射到 ${expectedFlag}`);
    const svg = redesign.renderLanguageFlagSvg(langCode, 24);
    assert.match(svg, /^<svg\b[^>]*viewBox="0 0 24 24"/, `${langCode} 必须输出 24x24 内联 SVG`);
    assert.ok(svg.includes(`data-flag-code="${expectedFlag}"`), `${langCode} SVG 须携带 data-flag-code="${expectedFlag}"`);
    assert.ok(svg.includes(`data-lang-code="${langCode}"`), `${langCode} SVG 须携带 data-lang-code="${langCode}"`);
    assert.ok(svg.includes('border-radius:50%'), `${langCode} SVG 必须为圆形裁剪`);
    assert.equal(REGIONAL_EMOJI_RE.test(svg), false, `${langCode} 不得包含系统 Emoji 国旗`);
    assert.equal(/https?:\/\//i.test(svg), false, `${langCode} 不得包含外部图片链接`);
  }

  // 专项国旗矢量细节校验
  const deSvg = redesign.renderLanguageFlagSvg('de', 24);
  assert.ok(deSvg.includes('#111111') && deSvg.includes('#dd0000') && deSvg.includes('#ffce00'), '德国国旗必须为黑红金 #111111/#dd0000/#ffce00');

  const ruSvg = redesign.renderLanguageFlagSvg('ru', 24);
  assert.ok(ruSvg.includes('#ffffff') && ruSvg.includes('#0039a6') && ruSvg.includes('#d52b1e'), '俄罗斯国旗必须为白蓝红 #ffffff/#0039a6/#d52b1e');

  const inSvg = redesign.renderLanguageFlagSvg('hi', 24);
  assert.ok(inSvg.includes('#ff9933') && inSvg.includes('#138808') && inSvg.includes('#000080') && inSvg.includes('<circle'), '印度国旗必须包含橙白绿三色与深蓝阿育王法轮小圆环');

  const thSvg = redesign.renderLanguageFlagSvg('th', 24);
  const thRects = thSvg.match(/<rect\b/g) || [];
  assert.equal(thRects.length, 5, '泰国国旗必须包含红白深蓝白红五道条纹');

  const noSvg = redesign.renderLanguageFlagSvg('nb-NO', 24);
  assert.ok(noSvg.includes('#ba0c2f') && noSvg.includes('#ffffff') && noSvg.includes('#00205b'), '挪威国旗必须包含红底+白十字+深蓝内十字');

  // 繁體中文（zh-TW / zh-HK / zh-MO / zh-Hant）港澳台三拼一 120° 圆形矢量徽章专项校验
  for (const variant of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant']) {
    const triSvg = redesign.renderLanguageFlagSvg(variant, 22);
    assert.ok(triSvg.includes('data-flag-code="HKTWMO"'), `${variant} 必须输出 data-flag-code="HKTWMO"`);
    assert.ok(triSvg.includes('data-lang-code="zh-TW"'), `${variant} 必须归一化为 data-lang-code="zh-TW"`);
    assert.ok(
      triSvg.includes('#de2910') && triSvg.includes('#000095') && triSvg.includes('#fe0000') && triSvg.includes('#00785e'),
      `${variant} 三拼一徽章必须同时包含香港红 #de2910、青天蓝 #000095、满地红 #fe0000、澳门绿 #00785e`
    );
    assert.ok(
      triSvg.includes('M12 12 L12 0 M12 12 L22.39 18 M12 12 L1.61 18'),
      `${variant} 三拼一徽章必须包含三条从圆心发出的 120° 扇区分界线`
    );
    assert.equal(triSvg.includes('<clipPath'), false, `${variant} 三拼一徽章严禁使用固定 id 的 <clipPath>`);
  }

  // 原有单地区 TW / HK 旗帜分支保持独立可用
  const twRegionSvg = redesign.renderRegionFlagSvg('TW', 22);
  const hkRegionSvg = redesign.renderRegionFlagSvg('HK', 22);
  assert.ok(twRegionSvg.includes('data-flag-code="TW"') && twRegionSvg.includes('#fe0000') && twRegionSvg.includes('#000095'), '单地区 TW 旗帜须保留');
  assert.ok(hkRegionSvg.includes('data-flag-code="HK"') && hkRegionSvg.includes('#de2910'), '单地区 HK 旗帜须保留');
});

test('2. sidebar-account.js 独立无 AGPlanPageRedesign 加载时 100% 零依赖回退渲染 21 国矢量国旗', () => {
  const saSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  const start = saSrc.indexOf('const SA_LANG_FLAG_MAP =');
  const end = saSrc.indexOf('function resolveSaLanguageCatalog(');
  assert.ok(start > 0 && end > start, 'sidebar-account.js 必须内置零依赖 21 国矢量国旗回退块');
  const snippet = saSrc.slice(start, end);
  const sb = {
    Map,
    Object,
    String,
    Number,
    globalThis: {}
  };
  sb.globalThis = sb;
  vm.runInNewContext(`${snippet}\nthis.__render = renderSaLanguageFlagSvg;`, sb);
  for (const [langCode, expectedFlag] of EXPECTED_LANG_FLAG_PAIRS) {
    const svg = sb.__render(langCode, 20);
    assert.match(svg, /^<svg\b[^>]*viewBox="0 0 24 24"/, `回退模式下 ${langCode} 须输出纯矢量 SVG`);
    assert.ok(
      svg.includes(`data-flag-code="${expectedFlag}"`),
      `回退模式下 ${langCode} 须精准映射到 ${expectedFlag}`
    );
    if (langCode === 'zh-TW') {
      assert.ok(
        svg.includes('#de2910') && svg.includes('#000095') && svg.includes('#fe0000') && svg.includes('#00785e'),
        '回退模式下 zh-TW 须渲染港澳台三拼一圆形 SVG'
      );
      assert.ok(
        svg.includes('M12 12 L12 0 M12 12 L22.39 18 M12 12 L1.61 18'),
        '回退模式下 zh-TW 三拼一徽章须包含三条 120° 扇区分界线'
      );
    }
    assert.equal(REGIONAL_EMOJI_RE.test(svg), false, `回退模式下 ${langCode} 不得出现系统 Emoji`);
  }
});

test('3. 真 Chromium E2E：严格卡片内 inset:0 填满 3D 滚屏、零重叠、实色底、白底国旗描边与选完丝滑收回', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const session = await verifyMod.launchReworkBrowserSession({ width: 1440, height: 920 });
  const { cdp } = session;

  try {
    await sleep(350);
    const result = await cdp.evaluate(`(async () => {
      const tick = (ms = 90) => new Promise(r => setTimeout(r, ms));
      const pill = document.getElementById('host-account-pill');
      pill.click();
      await tick(340);

      const popHost = document.getElementById('ag-sidebar-account-popover-host');
      const root = popHost.shadowRoot;
      const pop = root.getElementById('ag-sa-popover');
      const langAct = root.getElementById('ag-sa-act-language');
      const langPreview = langAct.querySelector('#ag-sa-lang-preview');
      const previewSvg = langAct.querySelector('#ag-sa-lang-flag svg');
      const previewNameEl = langAct.querySelector('#ag-sa-lang-current');
      const previewText = previewNameEl?.textContent?.trim() || '';
      const previewNameDisplay = previewNameEl ? getComputedStyle(previewNameEl).display : '';
      const previewNameRect = previewNameEl ? previewNameEl.getBoundingClientRect() : { width: 0, height: 0 };
      const previewBoxRect = langPreview ? langPreview.getBoundingClientRect() : { width: 0, height: 0 };
      const previewFlagRect = previewSvg ? previewSvg.getBoundingClientRect() : { width: 0, height: 0 };
      const previewTitle = langPreview?.getAttribute('title') || '';
      const previewAriaLabel = langPreview?.getAttribute('aria-label') || '';
      const previewDataLangLabel = langPreview?.getAttribute('data-lang-label') || '';
      const langActTitle = langAct.getAttribute('title') || '';
      const langActAriaLabel = langAct.getAttribute('aria-label') || '';
      const langActDataLangLabel = langAct.getAttribute('data-lang-label') || '';
      const popRectBefore = pop.getBoundingClientRect();
      const popOffsetBefore = { w: pop.offsetWidth, h: pop.offsetHeight };

      // 点击语言后在原卡片边界内 100% 填满展开 3D 滚屏（绝不撑宽/撑高卡片，也不弹旧 dialog:modal）
      langAct.click();
      await tick(220);

      const hasLegacyDialog = Boolean(root.querySelector('dialog:modal'));
      const wheel = root.querySelector('.sa-language-wheel.sa-language-wheel-overlay:not([hidden])');
      const popRectDuring = pop.getBoundingClientRect();
      const popOffsetSame = pop.offsetWidth === popOffsetBefore.w && pop.offsetHeight === popOffsetBefore.h;
      const wheelRect = wheel.getBoundingClientRect();
      const wheelStyle = getComputedStyle(wheel);
      const hasRegionChips = Boolean(wheel.querySelector('.sa-lw-chips, .sa-lw-chip'));
      const emptyEl = wheel.querySelector('#ag-sa-lw-empty');
      const emptyHiddenDisplay = emptyEl ? getComputedStyle(emptyEl).display : '';
      const backBtn = wheel.querySelector('#ag-sa-lw-back');
      const closeBtn = wheel.querySelector('#ag-sa-lw-close');
      const backRect = backBtn.getBoundingClientRect();
      const closeRect = closeBtn.getBoundingClientRect();

      const items = [...wheel.querySelectorAll('.sa-lw-item')];
      const svgMeta = items.map((btn) => {
        const svg = btn.querySelector('svg.ag-plan-flag-svg');
        const rimCircle = svg?.querySelector('circle.ag-flag-rim');
        const nativeEl = btn.querySelector('.sa-lw-native');
        const subEl = btn.querySelector('.sa-lw-sub');
        return {
          code: btn.getAttribute('data-lang-code'),
          flagCode: svg?.getAttribute('data-flag-code') || '',
          hasSvg: Boolean(svg && svg.querySelectorAll('rect,circle,path,polygon').length > 0),
          hasRim: Boolean(rimCircle),
          nativeText: nativeEl?.textContent || '',
          subText: subEl?.textContent || '',
          hasEmoji: /[\\u{1F1E6}-\\u{1F1FF}]/u.test(btn.textContent || '')
        };
      });
      const enMeta = svgMeta.find((x) => x.code === 'en');

      // 检查 3D 景深样式：中心聚焦行无虚化，相邻行带 blur 与降透明
      const focusedItem = items.find((b) => b.getAttribute('aria-selected') === 'true');
      const focusedIdx = items.indexOf(focusedItem);
      const neighborItem = items[focusedIdx === 0 ? 1 : focusedIdx - 1];
      const focusedFilter = focusedItem?.style.filter || '';
      const focusedOpacity = Number(focusedItem?.style.opacity || '0');
      const neighborFilter = neighborItem?.style.filter || '';
      const neighborOpacity = Number(neighborItem?.style.opacity || '1');

      // 1) 测试鼠标 wheel 事件驱动滚轮滚动与惯性吸附
      const vp = wheel.querySelector('#ag-sa-lw-viewport');
      const focusedBeforeWheel = wheel.querySelector('#ag-sa-lw-pill')?.getAttribute('data-focused-lang');
      for (let i = 0; i < 4; i++) {
        vp.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
        await tick(25);
      }
      await tick(420);
      const focusedAfterWheel = wheel.querySelector('#ag-sa-lw-pill')?.getAttribute('data-focused-lang');

      // 2) 测试指针拖拽滑动（并拖出浮窗外松开，验证防误关守卫）
      const vpRect = vp.getBoundingClientRect();
      const startX = vpRect.left + vpRect.width / 2;
      const startY = vpRect.top + vpRect.height / 2;
      vp.dispatchEvent(new PointerEvent('pointerdown', { clientX: startX, clientY: startY, button: 0, pointerId: 1, bubbles: true, composed: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: startX, clientY: startY - 96, pointerId: 1, bubbles: true, composed: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: vpRect.right + 120, clientY: vpRect.bottom + 80, pointerId: 1, bubbles: true, composed: true }));
      document.body.dispatchEvent(new MouseEvent('click', { clientX: vpRect.right + 120, clientY: vpRect.bottom + 80, bubbles: true, composed: true }));
      await tick(320);
      const stayedOpenAfterDragOut = !pop.hidden && !wheel.hidden;

      // 3) 测试搜索无结果时展示空状态，清空搜索后恢复 21 项且空状态 100% 隐藏
      const searchInput = wheel.querySelector('#ag-sa-lw-search');
      searchInput.value = 'zzzz-no-match';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await tick(40);
      const emptyShownWhenNoMatch = !emptyEl.hidden && getComputedStyle(emptyEl).display !== 'none';
      searchInput.value = '';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await tick(40);
      const allCountAfterClear = wheel.querySelectorAll('.sa-lw-item').length;
      const emptyHiddenAfterClear = emptyEl.hidden && getComputedStyle(emptyEl).display === 'none';

      // 4) 测试点击非中心行 -> 平滑吸附居中（暂不收回）；再点正中心行 -> 立即切换语言并丝滑收回恢复切号卡片！
      const deItem = [...wheel.querySelectorAll('.sa-lw-item')].find((b) => b.getAttribute('data-lang-code') === 'de');
      const langBeforeFirstClick = window.__AGContextMeter.getPanelLanguage();
      deItem.click();
      await tick(260);
      const focusedAfterFirstClick = wheel.querySelector('#ag-sa-lw-pill')?.getAttribute('data-focused-lang');
      const stillOpenAfterFocusClick = !wheel.hidden;
      const langStillUnchangedOnFocusClick = window.__AGContextMeter.getPanelLanguage() === langBeforeFirstClick;
      // 再次点击正中心已聚焦行立即切换并丝滑收回
      deItem.click();
      await tick(220);
      const langAfterConfirmClick = window.__AGContextMeter.getPanelLanguage();
      const wheelRetractedAfterConfirm = Boolean(root.getElementById('ag-sa-language-view')?.hidden);
      const popoverKeptOpenAfterConfirm = !pop.hidden;
      const flagUpdatedToDe = root.querySelector('#ag-sa-lang-flag svg')?.getAttribute('data-flag-code') === 'DE';
      const afterConfirmNameEl = root.querySelector('#ag-sa-lang-current');
      const afterConfirmNameDisplay = afterConfirmNameEl ? getComputedStyle(afterConfirmNameEl).display : '';
      const afterConfirmNameWidth = afterConfirmNameEl ? afterConfirmNameEl.getBoundingClientRect().width : -1;
      const afterConfirmPreviewWidth = root.querySelector('#ag-sa-lang-preview')?.getBoundingClientRect?.().width ?? -1;
      const afterConfirmPreviewLabel = root.querySelector('#ag-sa-lang-preview')?.getAttribute('data-lang-label') || '';
      const afterConfirmActAriaLabel = root.getElementById('ag-sa-act-language')?.getAttribute('aria-label') || '';

      // 5) 测试 [←] 返回按钮 与 Escape 键仅收回滚屏回到切号卡片（不关闭整张切号卡片）
      root.getElementById('ag-sa-act-language').click();
      await tick(200);
      root.querySelector('#ag-sa-lw-back').click();
      await tick(220);
      const backRetractedAndKeptCard = root.getElementById('ag-sa-language-view').hidden && !pop.hidden;

      root.getElementById('ag-sa-act-language').click();
      await tick(200);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tick(220);
      const escRetractedOnlyWheel = root.getElementById('ag-sa-language-view').hidden && !pop.hidden;

      // 6) 测试浅色主题下实色白底与白底国旗清晰描边变量
      await window.__AGContextMeter?.setThemeModeAndSyncForTest?.('light');
      await tick(100);
      root.getElementById('ag-sa-act-language').click();
      await tick(200);
      const lightWheelStyle = getComputedStyle(root.getElementById('ag-sa-language-view'));
      const lightBgColor = lightWheelStyle.backgroundColor;
      const lightFlagRim = lightWheelStyle.getPropertyValue('--ag-flag-rim').trim();
      await window.__AGContextMeter?.setThemeModeAndSyncForTest?.('dark');
      await tick(100);
      const darkWheelStyle = getComputedStyle(root.getElementById('ag-sa-language-view'));
      const darkBgColor = darkWheelStyle.backgroundColor;
      const darkFlagRim = darkWheelStyle.getPropertyValue('--ag-flag-rim').trim();

      // 关闭菜单
      document.body.click();
      await tick(220);

      // 7) 验证主设置页语言触发器（圆形矢量国旗 + 双语名 + 点击弹同款 3D 滚轮）
      const settingsTest = (() => {
        const redesign = window.AGPlanPageRedesign;
        const container = document.createElement('div');
        container.className = 'ag-ns-page';
        container.setAttribute('data-theme', 'dark');
        container.innerHTML = '<div id="ag-ns-row-panel-lang" class="ag-ns-row"><select id="ag-ns-sel-panelLanguage" class="ag-ns-select" data-ag-ns-select="panelLanguage">'
          + '<option value="zh-CN">简体中文</option><option value="en">English</option><option value="ja">日本語</option><option value="de">Deutsch</option>'
          + '</select></div>';
        document.body.appendChild(container);
        const sel = container.querySelector('#ag-ns-sel-panelLanguage');
        sel.value = 'de';
        let wheelOpened = false;
        let selectedViaSettingsWheel = '';
        if (redesign && typeof redesign.openLanguageWheelPopover === 'function') {
          const handle = redesign.openLanguageWheelPopover({
            doc: document,
            win: window,
            triggerEl: sel,
            currentLang: 'de',
            theme: 'dark',
            onSelect: (code) => { selectedViaSettingsWheel = code; }
          });
          wheelOpened = Boolean(handle && document.querySelector('[data-plan-wheel-overlay="language"] .ag-pw-item[data-lang-code="ja"]'));
          const jaOpt = document.querySelector('[data-plan-wheel-overlay="language"] .ag-pw-item[data-lang-code="ja"]');
          jaOpt?.click();
          document.querySelector('[data-plan-wheel-overlay="language"] [data-r="pill"]')?.click();
        }
        container.remove();
        return { wheelOpened, selectedViaSettingsWheel };
      })();

      return {
        hasPreviewFlagSvg: Boolean(previewSvg),
        previewFlagCode: previewSvg?.getAttribute('data-flag-code') || '',
        previewText,
        previewNameDisplay,
        previewNameWidth: Math.round(previewNameRect.width),
        previewNameHeight: Math.round(previewNameRect.height),
        previewBoxWidth: Math.round(previewBoxRect.width),
        previewFlagWidth: Math.round(previewFlagRect.width),
        previewFlagHeight: Math.round(previewFlagRect.height),
        previewTitle,
        previewAriaLabel,
        previewDataLangLabel,
        langActTitle,
        langActAriaLabel,
        langActDataLangLabel,
        hasLegacyDialog,
        popOffsetSame,
        cardWidthDiff: Math.abs(popRectDuring.width - popRectBefore.width),
        cardHeightDiff: Math.abs(popRectDuring.height - popRectBefore.height),
        overlayInsetDiff: Math.max(
          Math.abs(wheelRect.left - popRectDuring.left),
          Math.abs(wheelRect.top - popRectDuring.top),
          Math.abs(wheelRect.width - popRectDuring.width),
          Math.abs(wheelRect.height - popRectDuring.height)
        ),
        wheelPosition: wheelStyle.position,
        hasRegionChips,
        emptyHiddenDisplay,
        backW: Math.round(backRect.width),
        backH: Math.round(backRect.height),
        closeW: Math.round(closeRect.width),
        closeH: Math.round(closeRect.height),
        svgCount: svgMeta.length,
        allHaveSvg: svgMeta.every((x) => x.hasSvg),
        allHaveRim: svgMeta.every((x) => x.hasRim),
        allHaveNativeText: svgMeta.every((x) => x.nativeText.trim().length > 0),
        anyEmoji: svgMeta.some((x) => x.hasEmoji),
        enSubText: enMeta?.subText || '',
        flagPairs: svgMeta.map((x) => [x.code, x.flagCode]),
        focusedFilter,
        focusedOpacity,
        neighborFilter,
        neighborOpacity,
        focusedBeforeWheel,
        focusedAfterWheel,
        stayedOpenAfterDragOut,
        emptyShownWhenNoMatch,
        allCountAfterClear,
        emptyHiddenAfterClear,
        focusedAfterFirstClick,
        stillOpenAfterFocusClick,
        langStillUnchangedOnFocusClick,
        langAfterConfirmClick,
        wheelRetractedAfterConfirm,
        popoverKeptOpenAfterConfirm,
        flagUpdatedToDe,
        afterConfirmNameDisplay,
        afterConfirmNameWidth: Math.round(afterConfirmNameWidth),
        afterConfirmPreviewWidth: Math.round(afterConfirmPreviewWidth),
        afterConfirmPreviewLabel,
        afterConfirmActAriaLabel,
        backRetractedAndKeptCard,
        escRetractedOnlyWheel,
        lightBgColor,
        lightFlagRim,
        darkBgColor,
        darkFlagRim,
        settingsTest
      };
    })()`);

    assert.equal(result.hasPreviewFlagSvg, true, '底部语言按钮右侧须显示当前语言圆形矢量国旗');
    assert.equal(result.previewFlagCode, 'CN');
    assert.ok(result.previewFlagWidth >= 16 && result.previewFlagHeight >= 16, `底部语言按钮右侧国旗须清晰可见（约 18px），当前 ${result.previewFlagWidth}x${result.previewFlagHeight}`);
    assert.equal(result.previewNameDisplay, 'none', '切号菜单语言行右侧语种文字 .sa-lang-current-name 须视觉隐藏');
    assert.equal(result.previewNameWidth, 0, '切号菜单语言行右侧语种文字不得占用可见宽度');
    assert.ok(result.previewBoxWidth <= 22, `语言行右侧预览区仅容纳 18px 圆形国旗无多余间距，当前宽 ${result.previewBoxWidth}px`);
    assert.ok(result.previewText.length > 0, '隐藏的 #ag-sa-lang-current DOM 节点须保留语种文本供读取');
    assert.equal(result.previewTitle, result.previewText, '#ag-sa-lang-preview 的 title 须保留当前语种说明');
    assert.equal(result.previewAriaLabel, result.previewText, '#ag-sa-lang-preview 的 aria-label 须保留当前语种说明');
    assert.equal(result.previewDataLangLabel, result.previewText, '#ag-sa-lang-preview 的 data-lang-label 须保留当前语种说明');
    assert.ok(result.langActTitle.includes(result.previewText), '#ag-sa-act-language 的 title 须包含当前语种说明');
    assert.ok(result.langActAriaLabel.includes(result.previewText), '#ag-sa-act-language 的 aria-label 须包含当前语种说明');
    assert.equal(result.langActDataLangLabel, result.previewText, '#ag-sa-act-language 的 data-lang-label 须保留当前语种说明');
    assert.equal(result.hasLegacyDialog, false, '严禁弹出旧模态 dialog:modal 窗口');
    assert.equal(result.popOffsetSame, true, '打开语言滚屏前后 #ag-sa-popover 布局宽高必须严格相等');
    assert.ok(result.cardWidthDiff <= 0.5 && result.cardHeightDiff <= 0.5, `打开语言滚屏严禁撑宽或撑高原卡片（dw=${result.cardWidthDiff}, dh=${result.cardHeightDiff}）`);
    assert.ok(result.overlayInsetDiff <= 1, `.sa-language-wheel-overlay 必须 100% 贴合填满原卡片（偏差 ${result.overlayInsetDiff}px）`);
    assert.equal(result.wheelPosition, 'absolute', '滚屏层须采用 position: absolute; inset: 0 贴合覆盖原卡片');
    assert.equal(result.hasRegionChips, false, '小卡片内应移除累赘大洲分类胶囊排');
    assert.equal(result.emptyHiddenDisplay, 'none', '非空状态下空状态提示必须 100% 隐藏零重叠');
    assert.ok(result.backW >= 32 && result.backH >= 32, `返回按钮热区应 >=32x32，当前 ${result.backW}x${result.backH}`);
    assert.ok(result.closeW >= 32 && result.closeH >= 32, `关闭按钮热区应 >=32x32，当前 ${result.closeW}x${result.closeH}`);
    assert.equal(result.svgCount, 21, '应渲染全部 21 种语言');
    assert.equal(result.allHaveSvg, true, '全部 21 种语言必须 100% 渲染纯矢量 SVG 国旗');
    assert.equal(result.allHaveRim, true, '全部 21 面圆形国旗必须内置清晰圆环描边');
    assert.equal(result.allHaveNativeText, true, '展开 3D 滚轮后每项须照常完整显示语种名称');
    assert.equal(result.anyEmoji, false, '全部 21 种语言严禁出现系统 Emoji 国旗');
    assert.equal(result.enSubText, 'United States · en-US', 'English 对照副标必须为 United States · en-US 绝不重复写 English');
    assert.deepEqual(result.flagPairs, EXPECTED_LANG_FLAG_PAIRS, '21 国代码到国旗映射必须 100% 精确');
    assert.equal(result.focusedFilter, 'none', '中心聚焦行不得模糊');
    assert.equal(result.focusedOpacity, 1, '中心聚焦行透明度应为 1');
    assert.match(result.neighborFilter, /blur\(/, '相邻行必须带有景深 blur 虚化');
    assert.ok(result.neighborOpacity < 0.9, '相邻行透明度应低于聚焦行');
    assert.notEqual(result.focusedAfterWheel, result.focusedBeforeWheel, '鼠标 wheel 滚轮事件应驱动聚焦语种切换');
    assert.equal(result.stayedOpenAfterDragOut, true, '内部拖拽滑出边界松开后不得误关浮窗');
    assert.equal(result.emptyShownWhenNoMatch, true, '无搜索命中时应展示空状态提示');
    assert.equal(result.allCountAfterClear, 21, '清空搜索词应恢复全部 21 国语言');
    assert.equal(result.emptyHiddenAfterClear, true, '恢复语言列表后空状态提示须 100% 隐藏');
    assert.equal(result.focusedAfterFirstClick, 'de', '点击非中心行应吸附聚焦至 Deutsch');
    assert.equal(result.stillOpenAfterFocusClick, true, '首次点击非中心行仅聚焦居中，不直接收回');
    assert.equal(result.langStillUnchangedOnFocusClick, true, '首次点击非中心行尚未立即切换语言');
    assert.equal(result.langAfterConfirmClick, 'de', '再次点击正中心已聚焦行应立即切换为 Deutsch');
    assert.equal(result.wheelRetractedAfterConfirm, true, '选好语言后滚屏应丝滑收回');
    assert.equal(result.popoverKeptOpenAfterConfirm, true, '选好收回滚屏后应恢复展示快捷切号卡片');
    assert.equal(result.flagUpdatedToDe, true, '收回后底部语言按钮应立即刷新为德国圆形国旗');
    assert.equal(result.afterConfirmNameDisplay, 'none', '切换为 Deutsch 收回后右侧语种文字仍须保持隐藏');
    assert.equal(result.afterConfirmNameWidth, 0, '切换为 Deutsch 收回后右侧语种文字仍不得占用可见宽度');
    assert.ok(result.afterConfirmPreviewWidth <= 22, `切换为 Deutsch 收回后右侧预览区仍仅容纳圆形国旗，当前宽 ${result.afterConfirmPreviewWidth}px`);
    assert.equal(result.afterConfirmPreviewLabel, 'Deutsch', '切换为 Deutsch 收回后 data-lang-label 须更新为 Deutsch');
    assert.ok(result.afterConfirmActAriaLabel.includes('Deutsch'), '切换为 Deutsch 收回后语言行 aria-label 须包含 Deutsch');
    assert.equal(result.backRetractedAndKeptCard, true, '点击返回按钮应收回滚屏并恢复切号卡片');
    assert.equal(result.escRetractedOnlyWheel, true, '滚屏打开时按 Escape 应仅收回滚屏，不直接关掉整张切号卡片');
    assert.equal(result.lightBgColor, 'rgb(255, 255, 255)', '浅色主题滚屏应为 100% 不透明实色白底 #ffffff');
    assert.equal(result.darkBgColor, 'rgb(22, 24, 30)', '深色主题滚屏应为 100% 不透明实色深底 #16181e');
    assert.match(result.lightFlagRim, /15,\s*23,\s*42,\s*0\.22/, '浅色主题白底国旗描边应为 rgba(15, 23, 42, 0.22)');
    assert.match(result.darkFlagRim, /255,\s*255,\s*255,\s*0\.22/, '深色主题国旗描边应为 rgba(255, 255, 255, 0.22)');
    assert.equal(result.settingsTest.wheelOpened, true, '主设置页共用 3D 国旗语言滚轮浮层应正常打开');
    assert.equal(result.settingsTest.selectedViaSettingsWheel, 'ja', '主设置页 3D 国旗语言滚轮应能选中并确认切换至 ja');
  } finally {
    await session.close();
  }
});
