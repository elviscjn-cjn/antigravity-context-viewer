'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

const EXPECTED_LANG_FLAG_PAIRS = [
  ['zh-CN', 'CN'],
  ['zh-TW', 'HK'],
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
  ['nb-NO', 'NO'],
  ['es-419', 'MX'],
  ['bn', 'BD'],
  ['cs', 'CZ'],
  ['fi', 'FI'],
  ['fil', 'PH'],
  ['kk', 'KZ'],
  ['ms', 'MY'],
  ['ro', 'RO'],
  ['si', 'LK'],
  ['sv', 'SE'],
  ['uz', 'UZ']
];

const REGIONAL_EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}]/u;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

test('1. 32 种面板语言精准映射纯矢量圆形 SVG 国旗（含 DE/RU/IN/TH/NO 及新增 11 国矢量细节与零 Emoji）', () => {
  const redesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));
  assert.equal(typeof redesign.renderLanguageFlagSvg, 'function');
  assert.equal(typeof redesign.resolveLanguageFlagCode, 'function');
  assert.equal(Object.keys(redesign.LANGUAGE_FLAG_CODE_MAP).length, 32);
  assert.equal(redesign.LANGUAGE_WHEEL_META.length, 32);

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

  const mxSvg = redesign.renderLanguageFlagSvg('es-419', 24);
  assert.ok(mxSvg.includes('#006847') && mxSvg.includes('#ffffff') && mxSvg.includes('#ce1126') && mxSvg.includes('#8c5a2b'), '墨西哥国旗须包含绿白红三竖条与中心徽记');

  const bdSvg = redesign.renderLanguageFlagSvg('bn', 24);
  assert.ok(bdSvg.includes('#006a4e') && bdSvg.includes('#f42a41') && bdSvg.includes('cx="10.6"'), '孟加拉国旗须包含深绿底与偏左红日');

  const czSvg = redesign.renderLanguageFlagSvg('cs', 24);
  assert.ok(czSvg.includes('#ffffff') && czSvg.includes('#d7141a') && czSvg.includes('#11457e') && czSvg.includes('<polygon'), '捷克国旗须包含上白下红与左侧蓝三角');

  const fiSvg = redesign.renderLanguageFlagSvg('fi', 24);
  assert.ok(fiSvg.includes('#ffffff') && fiSvg.includes('#003580') && fiSvg.includes('M8.5 0v24M0 12h24'), '芬兰国旗须包含白底与蓝北欧十字');

  const phSvg = redesign.renderLanguageFlagSvg('fil', 24);
  assert.ok(phSvg.includes('#0038a8') && phSvg.includes('#ce1126') && phSvg.includes('#fcd116') && phSvg.includes('<polygon'), '菲律宾国旗须包含上蓝下红与左侧白三角金日三星');

  const kzSvg = redesign.renderLanguageFlagSvg('kk', 24);
  assert.ok(kzSvg.includes('#00afca') && kzSvg.includes('#fec50c'), '哈萨克斯坦国旗须包含天蓝底与金日金鹰纹');

  const mySvg = redesign.renderLanguageFlagSvg('ms', 24);
  assert.ok(mySvg.includes('#cc0001') && mySvg.includes('#010066') && mySvg.includes('#ffcc00') && mySvg.includes('<polygon'), '马来西亚国旗须包含红白条纹与深蓝底金色新月星芒');

  const roSvg = redesign.renderLanguageFlagSvg('ro', 24);
  assert.ok(roSvg.includes('#002b7f') && roSvg.includes('#fcd116') && roSvg.includes('#ce1126'), '罗马尼亚国旗须包含蓝黄红三竖条');

  const lkSvg = redesign.renderLanguageFlagSvg('si', 24);
  assert.ok(lkSvg.includes('#ffbe29') && lkSvg.includes('#00534e') && lkSvg.includes('#eb7400') && lkSvg.includes('#8d153a'), '斯里兰卡国旗须包含金框狮子褐绿橙面板');

  const seSvg = redesign.renderLanguageFlagSvg('sv', 24);
  assert.ok(seSvg.includes('#006aa7') && seSvg.includes('#fecc00') && seSvg.includes('M8.5 0v24M0 12h24'), '瑞典国旗须包含蓝底与黄北欧十字');

  const uzSvg = redesign.renderLanguageFlagSvg('uz', 24);
  assert.ok(uzSvg.includes('#0099b5') && uzSvg.includes('#ce1126') && uzSvg.includes('#ffffff') && uzSvg.includes('#1eb53a'), '乌兹别克斯坦国旗须包含蓝白绿三横条红细边与新月星');

  for (const variant of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant']) {
    const hkSvg = redesign.renderLanguageFlagSvg(variant, 22);
    assert.ok(hkSvg.includes('data-flag-code="HK"'), `${variant} 必须输出 data-flag-code="HK"`);
    assert.ok(hkSvg.includes('data-lang-code="zh-TW"'), `${variant} 必须归一化为 data-lang-code="zh-TW"`);
    assert.ok(hkSvg.includes('<rect width="24" height="24" fill="#de2910"/>'), `${variant} 香港旗必须采用洋紫荆红底 #de2910`);
    assert.ok(hkSvg.includes('translate(12 12)'), `${variant} 香港旗必须以中心 (12, 12) 展开洋紫荆花`);
    for (const deg of [72, 144, 216, 288]) {
      assert.ok(hkSvg.includes(`rotate(${deg})`), `${variant} 香港紫荆花必须包含 ${deg}° 旋转花瓣`);
    }
    assert.ok(hkSvg.includes('fill="#ffffff"') && hkSvg.includes('stroke="#de2910"'), `${variant} 香港紫荆花须含白色花瓣与红色花蕊细线`);
    assert.equal(hkSvg.includes('stroke-dasharray'), false, `${variant} 香港紫荆花不得退回旧虚线圆圈`);
    assert.equal(hkSvg.includes('<clipPath'), false, `${variant} 香港紫荆旗严禁使用固定 id 的 <clipPath>`);
  }

  const twRegionSvg = redesign.renderRegionFlagSvg('TW', 22);
  const hkRegionSvg = redesign.renderRegionFlagSvg('HK', 22);
  assert.ok(twRegionSvg.includes('data-flag-code="TW"') && twRegionSvg.includes('#fe0000') && twRegionSvg.includes('#000095'), '单地区 TW 旗帜须保留');
  assert.ok(hkRegionSvg.includes('data-flag-code="HK"') && hkRegionSvg.includes('#de2910') && hkRegionSvg.includes('rotate(288)'), '单地区 HK 旗帜须为升级版五瓣洋紫荆红旗');
});

test('2. sidebar-account.js 独立无 AGPlanPageRedesign 加载时 100% 零依赖回退渲染 32 国矢量国旗', () => {
  const saSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  const start = saSrc.indexOf('const SA_LANG_FLAG_MAP =');
  const end = saSrc.indexOf('function resolveSaLanguageCatalog(');
  assert.ok(start > 0 && end > start, 'sidebar-account.js 必须内置零依赖 32 国矢量国旗回退块');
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
        svg.includes('<rect width="24" height="24" fill="#de2910"/>') && svg.includes('translate(12 12)') && svg.includes('rotate(288)'),
        '回退模式下 zh-TW 须渲染五瓣洋紫荆香港红旗 SVG'
      );
      assert.equal(svg.includes('stroke-dasharray'), false, '回退模式下 zh-TW 香港旗不得使用虚线圆圈');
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
      const langLeftEl = langAct.querySelector('.sa-action-left');
      const langLeftText = langLeftEl?.textContent?.trim() || '';
      const langLeftHasGlobeIcon = Boolean(langLeftEl?.querySelector('svg'));
      const langPreview = langAct.querySelector('#ag-sa-lang-preview');
      const langFlagSlot = langAct.querySelector('#ag-sa-lang-flag');
      const previewSvg = langAct.querySelector('#ag-sa-lang-flag svg');
      const previewNameEl = langAct.querySelector('#ag-sa-lang-current');
      const previewText = previewNameEl?.textContent?.trim() || '';
      const previewBoxDisplay = langPreview ? getComputedStyle(langPreview).display : '';
      const previewFlagDisplay = langFlagSlot ? getComputedStyle(langFlagSlot).display : '';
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
        const svgStyle = svg ? getComputedStyle(svg) : null;
        const rimCircle = svg?.querySelector('circle.ag-flag-rim');
        const nativeEl = btn.querySelector('.sa-lw-native');
        const subEl = btn.querySelector('.sa-lw-sub');
        return {
          code: btn.getAttribute('data-lang-code'),
          flagCode: svg?.getAttribute('data-flag-code') || '',
          hasSvg: Boolean(svg && svg.querySelectorAll('rect,circle,path,polygon').length > 0),
          svgDisplay: svgStyle?.display || '',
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

      // 4) 测试点击非中心行 -> 单击一步即刻确认切换语言并丝滑收回恢复切号卡片（消灭两步点击 ~0.5s 延迟）！
      const deItem = [...wheel.querySelectorAll('.sa-lw-item')].find((b) => b.getAttribute('data-lang-code') === 'de');
      deItem.click();
      await tick(220);
      const langAfterConfirmClick = window.__AGContextMeter.getPanelLanguage();
      const wheelRetractedAfterConfirm = Boolean(root.getElementById('ag-sa-language-view')?.hidden);
      const popoverKeptOpenAfterConfirm = !pop.hidden;
      const afterConfirmPreviewEl = root.querySelector('#ag-sa-lang-preview');
      const afterConfirmFlagSlotEl = root.querySelector('#ag-sa-lang-flag');
      const afterConfirmPreviewDisplay = afterConfirmPreviewEl ? getComputedStyle(afterConfirmPreviewEl).display : '';
      const afterConfirmFlagDisplay = afterConfirmFlagSlotEl ? getComputedStyle(afterConfirmFlagSlotEl).display : '';
      const afterConfirmFlagRect = afterConfirmFlagSlotEl ? afterConfirmFlagSlotEl.getBoundingClientRect() : { width: -1, height: -1 };
      const afterConfirmNameEl = root.querySelector('#ag-sa-lang-current');
      const afterConfirmNameDisplay = afterConfirmNameEl ? getComputedStyle(afterConfirmNameEl).display : '';
      const afterConfirmNameWidth = afterConfirmNameEl ? afterConfirmNameEl.getBoundingClientRect().width : -1;
      const afterConfirmPreviewWidth = afterConfirmPreviewEl?.getBoundingClientRect?.().width ?? -1;
      const afterConfirmPreviewLabel = afterConfirmPreviewEl?.getAttribute('data-lang-label') || '';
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
        let portalMountedInBody = false;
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
          const portalEl = document.querySelector('[data-ag-plan-wheel-portal="language"]');
          portalMountedInBody = Boolean(portalEl && portalEl.parentNode === document.body && portalEl.shadowRoot?.contains(handle?.box));
          const overlayRoot = handle?.box || portalEl?.shadowRoot || document;
          wheelOpened = Boolean(handle && overlayRoot.querySelector('.ag-pw-item[data-lang-code="ja"]'));
          const jaOpt = overlayRoot.querySelector('.ag-pw-item[data-lang-code="ja"]');
          jaOpt?.click();
          overlayRoot.querySelector('[data-r="pill"]')?.click();
        }
        container.remove();
        return { wheelOpened, portalMountedInBody, selectedViaSettingsWheel };
      })();

      return {
        langLeftText,
        langLeftHasGlobeIcon,
        hasPreviewFlagSvg: Boolean(previewSvg),
        previewFlagCode: previewSvg?.getAttribute('data-flag-code') || '',
        previewText,
        previewBoxDisplay,
        previewFlagDisplay,
        previewNameDisplay,
        previewNameWidth: Math.round(previewNameRect.width),
        previewNameHeight: Math.round(previewNameRect.height),
        previewBoxWidth: Math.round(previewBoxRect.width),
        previewBoxHeight: Math.round(previewBoxRect.height),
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
        allSvgVisible: svgMeta.every((x) => x.svgDisplay !== 'none'),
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
        langAfterConfirmClick,
        wheelRetractedAfterConfirm,
        popoverKeptOpenAfterConfirm,
        afterConfirmPreviewDisplay,
        afterConfirmFlagDisplay,
        afterConfirmFlagWidth: Math.round(afterConfirmFlagRect.width),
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

    assert.equal(result.langLeftHasGlobeIcon, true, '切号菜单语言行左侧须保留线性地球图标');
    assert.ok(result.langLeftText.length > 0, '切号菜单语言行左侧须保留「语言」文字');
    assert.equal(result.previewBoxDisplay, 'none', '切号菜单语言行右侧 #ag-sa-lang-preview 必须整体隐藏（display: none）');
    assert.equal(result.previewFlagDisplay, 'none', '切号菜单语言行右侧 #ag-sa-lang-flag 国旗槽必须隐藏（display: none）');
    assert.equal(result.previewNameDisplay, 'none', '切号菜单语言行右侧语种文字 .sa-lang-current-name 须视觉隐藏');
    assert.equal(result.previewBoxWidth, 0, '切号菜单语言行右侧 #ag-sa-lang-preview 不得占用可见宽度');
    assert.equal(result.previewFlagWidth, 0, '切号菜单语言行右侧国旗不得占用可见宽度');
    assert.equal(result.previewFlagHeight, 0, '切号菜单语言行右侧国旗不得占用可见高度');
    assert.equal(result.previewNameWidth, 0, '切号菜单语言行右侧语种文字不得占用可见宽度');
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
    assert.equal(result.svgCount, 32, '应渲染全部 32 种语言');
    assert.equal(result.allHaveSvg, true, '全部 32 种语言必须 100% 渲染纯矢量 SVG 国旗');
    assert.equal(result.allSvgVisible, true, '展开语言滚轮选择页后 32 枚圆形国旗必须全部可见');
    assert.equal(result.allHaveRim, true, '全部 32 面圆形国旗必须内置清晰圆环描边');
    assert.equal(result.allHaveNativeText, true, '展开 3D 滚轮后每项须照常完整显示语种名称');
    assert.equal(result.anyEmoji, false, '全部 32 种语言严禁出现系统 Emoji 国旗');
    assert.equal(result.enSubText, 'United States · en-US', 'English 对照副标必须为 United States · en-US 绝不重复写 English');
    assert.deepEqual(result.flagPairs, EXPECTED_LANG_FLAG_PAIRS, '32 国代码到国旗映射必须 100% 精确');
    assert.equal(result.focusedFilter, 'none', '中心聚焦行不得模糊');
    assert.equal(result.focusedOpacity, 1, '中心聚焦行透明度应为 1');
    assert.match(result.neighborFilter, /blur\(/, '相邻行必须带有景深 blur 虚化');
    assert.ok(result.neighborOpacity < 0.9, '相邻行透明度应低于聚焦行');
    assert.notEqual(result.focusedAfterWheel, result.focusedBeforeWheel, '鼠标 wheel 滚轮事件应驱动聚焦语种切换');
    assert.equal(result.stayedOpenAfterDragOut, true, '内部拖拽滑出边界松开后不得误关浮窗');
    assert.equal(result.emptyShownWhenNoMatch, true, '无搜索命中时应展示空状态提示');
    assert.equal(result.allCountAfterClear, 32, '清空搜索词应恢复全部 32 国语言');
    assert.equal(result.emptyHiddenAfterClear, true, '恢复语言列表后空状态提示须 100% 隐藏');
    assert.equal(result.langAfterConfirmClick, 'de', '单击任意语言行（含非中心行）应一步即刻切换为 Deutsch');
    assert.equal(result.wheelRetractedAfterConfirm, true, '选好语言后滚屏应丝滑收回');
    assert.equal(result.popoverKeptOpenAfterConfirm, true, '选好收回滚屏后应恢复展示快捷切号卡片');
    assert.equal(result.afterConfirmPreviewDisplay, 'none', '切换为 Deutsch 收回后切号菜单语言行右侧预览区须继续保持隐藏（不挂国旗）');
    assert.equal(result.afterConfirmFlagDisplay, 'none', '切换为 Deutsch 收回后切号菜单语言行右侧国旗槽须继续保持 display: none');
    assert.equal(result.afterConfirmFlagWidth, 0, '切换为 Deutsch 收回后切号菜单语言行右侧国旗不得占用可见宽度');
    assert.equal(result.afterConfirmNameDisplay, 'none', '切换为 Deutsch 收回后右侧语种文字仍须保持隐藏');
    assert.equal(result.afterConfirmNameWidth, 0, '切换为 Deutsch 收回后右侧语种文字仍不得占用可见宽度');
    assert.equal(result.afterConfirmPreviewWidth, 0, `切换为 Deutsch 收回后右侧预览区宽度必须为 0，当前宽 ${result.afterConfirmPreviewWidth}px`);
    assert.equal(result.afterConfirmPreviewLabel, 'Deutsch', '切换为 Deutsch 收回后 data-lang-label 须更新为 Deutsch');
    assert.ok(result.afterConfirmActAriaLabel.includes('Deutsch'), '切换为 Deutsch 收回后语言行 aria-label 须包含 Deutsch');
    assert.equal(result.backRetractedAndKeptCard, true, '点击返回按钮应收回滚屏并恢复切号卡片');
    assert.equal(result.escRetractedOnlyWheel, true, '滚屏打开时按 Escape 应仅收回滚屏，不直接关掉整张切号卡片');
    assert.equal(result.lightBgColor, 'rgb(255, 255, 255)', '浅色主题滚屏应为 100% 不透明实色白底 #ffffff');
    assert.equal(result.darkBgColor, 'rgb(22, 24, 30)', '深色主题滚屏应为 100% 不透明实色深底 #16181e');
    assert.match(result.lightFlagRim, /15,\s*23,\s*42,\s*0\.22/, '浅色主题白底国旗描边应为 rgba(15, 23, 42, 0.22)');
    assert.match(result.darkFlagRim, /255,\s*255,\s*255,\s*0\.22/, '深色主题国旗描边应为 rgba(255, 255, 255, 0.22)');
    assert.equal(result.settingsTest.wheelOpened, true, '主设置页共用 3D 国旗语言滚轮浮层应正常打开');
    assert.equal(result.settingsTest.portalMountedInBody, true, '主设置页 3D 国旗语言滚轮应挂载于顶层 document.body ShadowRoot portal');
    assert.equal(result.settingsTest.selectedViaSettingsWheel, 'ja', '主设置页 3D 国旗语言滚轮应能选中并确认切换至 ja');
  } finally {
    await session.close();
  }
});

test('4. openLanguageWheelPopover 脱离设置页 ShadowRoot 挂载顶层 body portal，视觉居中、防包含块偏移与清理监听器', () => {
  const redesign = require(path.join(ROOT, 'src', 'renderer', 'plan-page-redesign.js'));

  const makeEl = (tag) => {
    const listeners = [];
    const attrs = Object.create(null);
    const styles = Object.create(null);
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      parentNode: null,
      style: {
        cssText: '',
        setProperty(k, v) { styles[k] = v; this[k] = v; },
        getPropertyValue(k) { return styles[k] || ''; }
      },
      innerHTML: '',
      className: '',
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      appendChild(ch) { this.children.push(ch); ch.parentNode = this; return ch; },
      remove() {
        if (this.parentNode) {
          this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
          this.parentNode = null;
        }
      },
      addEventListener(type, fn, cap) { listeners.push({ type, fn, cap: Boolean(cap) }); },
      removeEventListener(type, fn, cap) {
        for (let i = listeners.length - 1; i >= 0; i--) {
          if (listeners[i].type === type && listeners[i].fn === fn && listeners[i].cap === Boolean(cap)) {
            listeners.splice(i, 1);
          }
        }
      },
      getListeners(type) { return type ? listeners.filter((x) => x.type === type) : listeners; },
      contains(node) { return node === this || this.children.some((c) => c.contains && c.contains(node)); },
      querySelector(sel) {
        if (sel === '#ag-plan-redesign-style') return this.children.find((c) => c.id === 'ag-plan-redesign-style') || null;
        return null;
      },
      querySelectorAll() { return []; },
      attachShadow() {
        const sr = makeEl('#shadow');
        this.shadowRoot = sr;
        return sr;
      },
      getBoundingClientRect() {
        if (this._rectFn) return this._rectFn();
        const l = parseFloat(this.style.left) || 0;
        const t = parseFloat(this.style.top) || 0;
        return { left: l, top: t, width: 392, height: 418 };
      },
      focus() { this._focused = true; }
    };
    return el;
  };

  const body = makeEl('body');
  const head = makeEl('head');
  const doc = makeEl('#document');
  doc.body = body;
  doc.head = head;
  doc.createElement = (t) => makeEl(t);
  const win = makeEl('window');
  win.innerWidth = 1280;
  win.innerHeight = 800;
  win.getComputedStyle = () => ({
    paddingLeft: '0px',
    paddingRight: '0px',
    overflow: 'visible',
    getPropertyValue: (k) => (k === '--ag-host-accent' ? '#3b82f6' : '')
  });

  const pageShadow = makeEl('#shadow');
  const scopeEl = makeEl('div');
  scopeEl.getBoundingClientRect = () => ({ left: 260, right: 1220, top: 40, bottom: 760, width: 960, height: 720 });
  const trigger = makeEl('button');
  trigger.isConnected = true;
  trigger.getRootNode = () => pageShadow;
  trigger.getBoundingClientRect = () => ({ left: 900, right: 1120, top: 240, bottom: 280, width: 220, height: 40 });

  const handle = redesign.openLanguageWheelPopover({
    doc,
    win,
    triggerEl: trigger,
    scopeEl,
    theme: 'light',
    currentLang: 'en'
  });
  assert.ok(handle);
  assert.equal(pageShadow.children.length, 0, '不得继续挂载进触发器所在的 pageShadow');
  assert.equal(body.children.length, 1, '必须挂载到 document.body 的独立 portal 宿主');
  const portal = body.children[0];
  assert.equal(portal.getAttribute('data-ag-plan-wheel-portal'), 'language');
  assert.equal(portal.getAttribute('data-ag-plugin-i18n'), 'true');
  assert.equal(portal.getAttribute('data-ag-ws-owned'), 'true');
  assert.equal(portal.getAttribute('data-ag-meter-ui'), 'true');
  assert.ok(portal.shadowRoot && portal.shadowRoot.contains(handle.box), '浮层 box 须位于 portal ShadowRoot 内保持样式隔离');
  assert.ok(portal.shadowRoot && portal.shadowRoot.contains(handle.backdrop), '背景遮罩 backdrop 须位于 portal ShadowRoot 内');
  assert.equal(handle.box.style.left, '544px', '应水平居中于设置页内容区 [260, 1220]：260 + (960 - 392) / 2 = 544px');
  assert.equal(handle.box.style.top, '184px', '应垂直居中（48% 视觉黄金线）：16 + (768 - 418) * 0.48 = 184px');
  assert.equal(handle.box.style.getPropertyValue('--ag-host-accent'), '#3b82f6', '应透传宿主主题强调色变量');
  assert.equal(handle.box.style.getPropertyValue('pointer-events'), 'auto', '浮层本体须显式允许指针事件');

  handle.box._rectFn = () => ({
    left: (parseFloat(handle.box.style.left) || 0) + 200,
    top: (parseFloat(handle.box.style.top) || 0) + 120,
    width: 392,
    height: 418
  });
  win.getListeners('resize')[0].fn();
  assert.equal(handle.box.style.left, '344px', '应补偿横向偏移 dx=200');
  assert.equal(handle.box.style.top, '64px', '应补偿纵向偏移 dy=120');
  handle.box._rectFn = null;

  let stopped = false;
  let prevented = false;
  const escListener = doc.getListeners('keydown').find((x) => x.cap === true);
  assert.ok(escListener, 'Escape 监听须注册在捕获阶段以防连带关闭宿主设置弹窗');
  escListener.fn({
    key: 'Escape',
    stopPropagation: () => { stopped = true; },
    preventDefault: () => { prevented = true; }
  });
  assert.equal(stopped, true);
  assert.equal(prevented, true);
  assert.equal(body.children.length, 0, '关闭后须移除顶层 portal 宿主');
  assert.equal(trigger._focused, true, '关闭后焦点应返回触发器');
  assert.equal(doc.getListeners('scroll').length, 0, '关闭后须清理 scroll 监听');
  assert.equal(win.getListeners('resize').length, 0, '关闭后须清理 resize 监听');

  redesign.openLanguageWheelPopover({ doc, win, triggerEl: trigger, scopeEl, theme: 'dark', currentLang: 'en' });
  assert.equal(body.children.length, 1);
  trigger.isConnected = false;
  doc.getListeners('scroll')[0].fn({ type: 'scroll', target: body, composedPath: () => [body] });
  assert.equal(body.children.length, 0, '触发器卸载后应自动关闭语言滚轮');

  const fallbackDoc = makeEl('#document');
  fallbackDoc.body = null;
  fallbackDoc.documentElement = null;
  fallbackDoc.createElement = (t) => makeEl(t);
  const fallbackShadow = makeEl('#shadow');
  const fallbackTrigger = makeEl('button');
  fallbackTrigger.getRootNode = () => fallbackShadow;
  fallbackTrigger.getBoundingClientRect = () => ({ left: 100, right: 260, top: 100, bottom: 132 });
  const fbHandle = redesign.openLanguageWheelPopover({
    doc: fallbackDoc,
    win,
    triggerEl: fallbackTrigger,
    theme: 'dark',
    currentLang: 'zh-CN'
  });
  assert.ok(fbHandle && fallbackShadow.contains(fbHandle.box));
  fbHandle.close();
});

test('5. 真 Chromium E2E (#487): 真实设置页 panelLanguage 位于 transform + overflow:hidden 弹窗时零 10px 幽灵空扁条、3D 滚轮首尾循环零顶部大空白且居中于设置页视觉中心', { timeout: 60000 }, async (t) => {
  const os = require('node:os');
  const { openTestBrowser } = require('./isolated-browser');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-lang-wheel-487-'));
  t.after(() => { try { fs.rmSync(tmpHome, { recursive: true, force: true }); } catch { } });
  const page = await openTestBrowser(t, tmpHome, function setup() {
    window.contextMeterAPI.readLocalMedia = async () => ({ ok: false });
  });
  if (!page) return;
  const { evaluate, waitFor } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.querySelector("#ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-about")');
  await evaluate('document.querySelector("#ag-cm-host-settings-page").shadowRoot.getElementById("ag-ns-flat-tab-about").click()');
  await waitFor('document.querySelector("#ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-sel-panelLanguage-trigger")?.offsetWidth > 0');

  const res = await evaluate(`(async () => {
    const tick = (ms = 90) => new Promise(r => setTimeout(r, ms));
    const hostPage = document.getElementById('ag-cm-host-settings-page');
    const sr = hostPage.shadowRoot;
    const settingsPage = sr.querySelector('.ag-ns-page');
    const sel = sr.getElementById('ag-ns-sel-panelLanguage');
    const wrap = sr.querySelector('.ag-ns-dd-wrap[data-dd-key="panelLanguage"]');
    const trigger = sr.getElementById('ag-ns-sel-panelLanguage-trigger');
    const ghostMenu = sr.getElementById('ag-ns-sel-panelLanguage-menu');
    trigger.scrollIntoView({ block: 'center' });
    await tick(60);
    // Simulate a transformed + overflow-clipped host Settings dialog ancestor around the visible trigger
    hostPage.style.transform = 'translate3d(60px, 30px, 0)';
    hostPage.style.overflow = 'hidden';

    let hostReceivedEsc = false;
    const onHostKeydown = (ev) => {
      if (ev.key === 'Escape') hostReceivedEsc = true;
    };
    hostPage.addEventListener('keydown', onHostKeydown);
    let changeCount = 0;
    let changedTo = '';
    sel.addEventListener('change', () => { changeCount++; changedTo = sel.value; });

    // 1) Click trigger to open language wheel (default zh-CN, index 0)
    trigger.click();
    await tick(180);

    const pageRect = settingsPage ? settingsPage.getBoundingClientRect() : hostPage.getBoundingClientRect();
    const pageCs = settingsPage ? getComputedStyle(settingsPage) : null;
    const pagePadL = Math.max(0, Number.parseFloat(pageCs?.paddingLeft) || 0);
    const pagePadR = Math.max(0, Number.parseFloat(pageCs?.paddingRight) || 0);
    const hostParentRect = hostPage.parentElement ? hostPage.parentElement.getBoundingClientRect() : { left: 16, right: window.innerWidth - 16 };
    const ghostHiddenAttr = ghostMenu.hidden === true;
    const ghostRect = ghostMenu.getBoundingClientRect();
    const ghostStyle = getComputedStyle(ghostMenu);
    const wrapHasOpen = wrap.classList.contains('is-open');
    const wrapHasExternal = wrap.classList.contains('is-external-popover');
    const portalEl = document.querySelector('[data-ag-plan-wheel-portal="language"]');
    const portalInBody = Boolean(portalEl && portalEl.parentNode === document.body);
    const backdropEl = portalEl?.shadowRoot?.querySelector('.ag-pw-backdrop[data-plan-wheel-backdrop="language"]');
    const floatingBox = portalEl?.shadowRoot?.querySelector('.ag-plan-wheel-floating[data-plan-wheel-overlay="language"]');
    const boxRect = floatingBox ? floatingBox.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    const vpEl = floatingBox?.querySelector('.ag-pw-viewport');
    const vpRect = vpEl ? vpEl.getBoundingClientRect() : { top: 0, bottom: 0, height: 0 };
    const wrapMode = vpEl?.getAttribute('data-wheel-wrap') || '';
    const allItems = floatingBox ? Array.from(floatingBox.querySelectorAll('.ag-pw-item')) : [];
    const boxItemsCount = allItems.length;
    const focusedEl = allItems.find((el) => el.getAttribute('aria-selected') === 'true');
    const focusedRect = focusedEl ? focusedEl.getBoundingClientRect() : null;
    const visibleAboveItems = allItems
      .filter((el) => el !== focusedEl && el.style.display !== 'none')
      .map((el) => ({ code: el.getAttribute('data-lang-code'), rect: el.getBoundingClientRect() }))
      .filter((x) => focusedRect && x.rect.bottom <= focusedRect.top + 6 && x.rect.bottom >= vpRect.top);
    const highestVisibleTopGap = visibleAboveItems.length
      ? Math.round(Math.min(...visibleAboveItems.map((x) => x.rect.top)) - vpRect.top)
      : 999;

    // 2) Click backdrop: closes wheel cleanly without leaking to underlying controls
    backdropEl?.click();
    await tick(140);
    const portalRemovedAfterBackdrop = !document.querySelector('[data-ag-plan-wheel-portal="language"]');
    const wrapClosedAfterBackdrop = !wrap.classList.contains('is-open') && !wrap.classList.contains('is-external-popover');

    // 3) Re-open and press Escape: closes wheel only, does not bubble to host dialog
    trigger.click();
    await tick(180);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tick(140);
    const portalRemovedAfterEsc = !document.querySelector('[data-ag-plan-wheel-portal="language"]');
    const wrapClosedAfterEsc = !wrap.classList.contains('is-open') && !wrap.classList.contains('is-external-popover');

    // 4) Re-open and click Japanese (ja), verifying select sync & full portal cleanup
    trigger.click();
    await tick(180);
    const portalEl2 = document.querySelector('[data-ag-plan-wheel-portal="language"]');
    const jaItem = portalEl2?.shadowRoot?.querySelector('.ag-pw-item[data-lang-code="ja"]');
    jaItem?.click();
    await tick(140);
    const portalRemovedAfterSelect = !document.querySelector('[data-ag-plan-wheel-portal="language"]');
    const wrapClosedAfterSelect = !wrap.classList.contains('is-open') && !wrap.classList.contains('is-external-popover');

    hostPage.removeEventListener('keydown', onHostKeydown);
    const visScopeLeft = Math.max(16, pageRect.left + pagePadL, hostParentRect.left);
    const visScopeRight = Math.min(window.innerWidth - 16, pageRect.right - pagePadR, hostParentRect.right);
    return {
      wrapHasOpen,
      wrapHasExternal,
      ghostHiddenAttr,
      ghostDisplay: ghostStyle.display,
      ghostWidth: Math.round(ghostRect.width),
      ghostHeight: Math.round(ghostRect.height),
      portalInBody,
      hasBackdrop: Boolean(backdropEl),
      wrapMode,
      visibleAboveCount: visibleAboveItems.length,
      visibleAboveCodes: visibleAboveItems.map((x) => x.code),
      highestVisibleTopGap,
      boxWidth: Math.round(boxRect.width),
      boxHeight: Math.round(boxRect.height),
      boxLeft: Math.round(boxRect.left),
      boxTop: Math.round(boxRect.top),
      boxRight: Math.round(boxRect.right),
      boxBottom: Math.round(boxRect.bottom),
      boxCenterX: Math.round((boxRect.left + boxRect.right) / 2),
      scopeCenterX: Math.round((visScopeLeft + visScopeRight) / 2),
      scopeLeft: Math.round(visScopeLeft),
      scopeRight: Math.round(visScopeRight),
      vw: window.innerWidth,
      vh: window.innerHeight,
      boxItemsCount,
      hostReceivedEsc,
      portalRemovedAfterBackdrop,
      wrapClosedAfterBackdrop,
      portalRemovedAfterEsc,
      wrapClosedAfterEsc,
      changeCount,
      changedTo,
      portalRemovedAfterSelect,
      wrapClosedAfterSelect
    };
  })()`);

  assert.equal(res.wrapHasOpen, true, '展开后触发器容器应保持 is-open 视觉状态');
  assert.equal(res.wrapHasExternal, true, '外部语言滚轮打开时须标记 is-external-popover');
  assert.equal(res.ghostHiddenAttr, true, '内置空 .ag-ns-dd-menu 必须置 hidden=true');
  assert.equal(res.ghostDisplay, 'none', '内置空 .ag-ns-dd-menu 必须为 display: none，禁止渲染 10px 空白圆角扁条');
  assert.equal(res.ghostWidth, 0, `内置空 .ag-ns-dd-menu 宽度必须为 0，当前 ${res.ghostWidth}px`);
  assert.equal(res.ghostHeight, 0, `内置空 .ag-ns-dd-menu 高度必须为 0，当前 ${res.ghostHeight}px`);
  assert.equal(res.portalInBody, true, '3D 语言滚轮 portal 必须直挂 document.body');
  assert.equal(res.hasBackdrop, true, '顶层语言选择器应渲染柔和背景遮罩以聚焦设置页视觉中心');
  assert.equal(res.boxItemsCount, 32, '顶层 3D 语言滚轮必须完整渲染全部 32 种语言');
  assert.equal(res.wrapMode, 'circular', '32 种语言默认应启用首尾无缝循环滚轮以消除顶部大片空白');
  assert.ok(res.visibleAboveCount >= 2, `默认选中首项 zh-CN 时焦点上方应展示至少 2 项循环前置语言，当前仅 ${res.visibleAboveCount} 项 (${JSON.stringify(res.visibleAboveCodes)})`);
  assert.ok(res.highestVisibleTopGap <= 48, `滚轮舞台顶部不得出现大片空白，当前最高可见项距顶 ${res.highestVisibleTopGap}px`);
  assert.ok(res.boxWidth >= 320 && res.boxHeight >= 280, `顶层 3D 滚轮尺寸不得被裁切，当前 ${res.boxWidth}x${res.boxHeight}`);
  assert.ok(res.boxLeft >= 12 && res.boxRight <= res.vw - 12 && res.boxTop >= 12 && res.boxBottom <= res.vh - 12,
    `顶层 3D 滚轮必须完整落在视口内，当前 rect=(${res.boxLeft},${res.boxTop},${res.boxRight},${res.boxBottom}) vs ${res.vw}x${res.vh}`);
  assert.ok(Math.abs(res.boxCenterX - res.scopeCenterX) <= 20,
    `顶层 3D 滚轮应水平居中于设置页可视内容区中心（boxCenterX=${res.boxCenterX}, scopeCenterX=${res.scopeCenterX}, scope=[${res.scopeLeft},${res.scopeRight}]）`);
  assert.equal(res.portalRemovedAfterBackdrop, true, '点击背景遮罩应关闭并清理 portalHost');
  assert.equal(res.wrapClosedAfterBackdrop, true, '点击背景遮罩后应清理 is-open 与 is-external-popover');
  assert.equal(res.hostReceivedEsc, false, '按 Escape 应被捕获阶段拦下，不得穿透关闭外层宿主设置弹窗');
  assert.equal(res.portalRemovedAfterEsc, true, '按 Escape 后应销毁顶层 portalHost');
  assert.equal(res.wrapClosedAfterEsc, true, '按 Escape 后应清理 is-open 与 is-external-popover');
  assert.equal(res.changeCount, 1, '单击目标语言应触发原生 select change 事件');
  assert.equal(res.changedTo, 'ja', '单击 ja 应更新 select.value 为 ja');
  assert.equal(res.portalRemovedAfterSelect, true, '选中后应移除顶层 portalHost');
  assert.equal(res.wrapClosedAfterSelect, true, '选中后应清理 is-open 与 is-external-popover');
});
