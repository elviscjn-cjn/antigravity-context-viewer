'use strict';
/**
 * 动效打磨回归（任务 2 粒子交叉溶解 + 任务 4 主题开关零矩形底框 / 合成线程位移）
 *
 * 覆盖：
 * 1. 换肤罩层挖洞必须使用「内切椭圆 + 羽化」径向渐变遮罩，几何上不存在矩形边；
 *    禁止回到 clip-path: path(evenodd, 大矩形 + 矩形扣洞) 的旧实现（实测会在切换瞬间闪出白/黑矩形方框）。
 * 2. 明暗罩层底色跟随宿主真实底色（不再硬编码 #f7f7f8 / #181818 造成淡出跳色），并按明暗缓存。
 * 3. 滑块位移由合成线程 WAAPI transform 动画驱动、调色板写入按 2.5% 量化、
 *    快速连点从滑块当前视觉位置续走，宿主换肤期间 suspend / resume 不产生半帧跳变。
 * 4. 粒子「虚变实」改为两级显形 + 粒子同步衰减的交叉溶解，交接前先把幽灵层排版/颜色对齐真实草稿。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const TQ = require('../lib/meter-task-quota');

function readUtf8(rel) {
  const root = path.resolve(__dirname, '..');
  const direct = path.join(root, rel);
  if (fs.existsSync(direct)) return fs.readFileSync(direct, 'utf8');
  return fs.readFileSync(path.join(root, 'lib', rel), 'utf8');
}

function loadThemeModule() {
  const src = readUtf8('src/renderer/theme-tri-switch.js');
  const fakeWindow = {};
  const fn = new Function('window', 'module', 'exports', src + '\n;');
  fn(fakeWindow, {}, {});
  return fakeWindow.AGThemeTriSwitch;
}

// =========================================================================
// 任务 4：换肤罩层挖洞
// =========================================================================
test('主题换肤罩层：软洞遮罩为内切椭圆径向渐变，零矩形边、零露底（旧 clip-path 矩形洞必须绝迹）', () => {
  const mod = loadThemeModule();
  assert.equal(typeof mod.buildWashHoleMask, 'function', '必须导出软洞遮罩构造函数');
  const hole = mod.buildWashHoleMask({ left: 1200, top: 8, width: 52, height: 26 });
  assert.equal(hole.available, true);
  assert.match(hole.maskImage, /^radial-gradient\(ellipse /);
  assert.ok(!/path\(/.test(hole.maskImage), '遮罩内禁止出现 path() 矩形路径');
  assert.ok(!/evenodd/.test(hole.maskImage), '遮罩禁止使用 evenodd 扣洞');
  // 外缘必须严格落在胶囊圆角矩形内部：否则会在胶囊外露出未换肤的旧底色带（即矩形方框的成因）
  assert.ok(hole.radiusX <= 52 / 2, `遮罩外缘不得超出胶囊：rx=${hole.radiusX}`);
  assert.ok(hole.radiusY <= 26 / 2, `遮罩外缘不得超出胶囊：ry=${hole.radiusY}`);
  assert.equal(hole.centerX, 1226);
  assert.equal(hole.centerY, 21);
  const coreMatch = hole.maskImage.match(/transparent\s+([\d.]+)%/);
  assert.ok(coreMatch, '遮罩必须带透明核心 + 羽化过渡');
  const core = Number(coreMatch[1]);
  assert.ok(core > 30 && core < 95, `透明核心比例需适中：${core}%`);
  // 无矩形同样不得出现在宿主侧
  const degenerate = mod.buildWashHoleMask({ left: 0, top: 0, width: 0, height: 0 });
  assert.equal(degenerate.available, false, '零尺寸必须安全降级');
  assert.equal(degenerate.maskImage, '');
});

test('主题换肤罩层：main.js 用软洞遮罩 + 缓存签名 + 宿主真实底色，禁止回退矩形 clip-path', () => {
  const main = readUtf8('src/renderer/main.js');
  const washBody = main.slice(main.indexOf('function ensureThemeWash(targetEff)'), main.indexOf('function removeThemeWash()'));
  assert.ok(washBody.length > 400, '必须能定位到换肤罩层构造函数');
  assert.ok(!/clipPath\s*=\s*`path\(evenodd/.test(washBody), '换肤罩层禁止再用 path(evenodd) 矩形扣洞');
  assert.ok(!washBody.includes('M0 0H${W}V${H}H0Z'), '禁止旧的整屏矩形路径拼装');
  assert.match(main, /function applyThemeWashHole\(wash, force = false\)/);
  assert.match(main, /wash\.style\.setProperty\('-webkit-mask-image', hole\.maskImage\)/);
  assert.match(main, /wash\.style\.setProperty\('mask-image', hole\.maskImage\)/);
  // 缓存：拖动预览每帧都会调用，矩形签名不变时不重建遮罩（旧实现每 pointermove 重建整屏 path 裁剪 = 卡顿主因）
  assert.match(main, /if \(!force && hole\.signature === themeWashHoleSignature\) return true;/);
  assert.match(main, /function resolveThemeWashBackground\(targetEff\)/);
  assert.match(main, /buildWashHoleMask\(\{ left: sw\.left, top: sw\.top, width: sw\.width, height: sw\.height \}\)/);
  // 罩层底色按明暗缓存，避免拖动预览每帧读宿主 computed style
  assert.match(main, /if \(themeWashBgCache\.key === key && themeWashBgCache\.value\) return themeWashBgCache\.value;/);
  assert.match(main, /themeWashBgCache = \{ key: '', value: '' \};/, '换肤结束后必须让底色缓存失效');
});

test('主题换肤罩层：滑块启动同时并发下发换肤且不 suspend 冻住滑块，重型面板刷新延后至淡出后执行', () => {
  const main = readUtf8('src/renderer/main.js');
  const mod = readUtf8('src/renderer/theme-tri-switch.js');
  assert.match(main, /const hostFlipPromise = waitHostFlip\(\);[\s\S]{0,180}const applyTask = Promise\.resolve\(\)\s*\.then\(\(\) => applyMenuThemeMode\(mode\)\)[\s\S]{0,420}await hostFlipPromise;/);
  assert.ok(!main.includes('menuBarThemeSwitch?.suspend?.()'), '换肤过渡期间不得 suspend 冻住 WAAPI 合成层滑块');
  assert.match(main, /isThemeTransitionActive = true;/, '换肤期间应开启过渡窗口标记以推迟非紧急重绘');
  assert.match(main, /scheduleDeferredThemeHeavyWork\(/, '换肤完成后应异步补齐热力图与图表重绘');
  assert.match(mod, /animElapsedAtSuspend/);
  assert.match(mod, /startThumbAnimation\(s\.progress, s\.to, Math\.max\(1, DURATION_MS - clamp\(s\.animElapsedAtSuspend/);
});

// =========================================================================
// 任务 4：滑块合成线程位移 + 调色板量化 + 高刷屏点阵节流
// =========================================================================
test('主题开关：滑块位移走 WAAPI transform（合成线程），调色板写入量化，快速连点从视觉位置续走', () => {
  const mod = readUtf8('src/renderer/theme-tri-switch.js');
  assert.match(mod, /const THUMB_EASING = 'cubic-bezier\(\.645,\.045,\.355,1\)';/);
  assert.match(mod, /anchor\.animate\(/);
  assert.match(mod, /transform: `translate3d\(\$\{\(clamp\(fromP, 0, 1\) \* TRAVEL_PX\)\.toFixed\(2\)\}px, 0, 0\)`/);
  assert.match(mod, /will-change: transform;/, '滑块必须处于可被合成的图层');
  // 量化：避免每帧重写十几个自定义属性导致三层 blur 锥形渐变整块重新栅格化
  assert.match(mod, /const PALETTE_QUANT_STEP = 0\.0(?:25|8);/);
  assert.match(mod, /if \(!force && bucket === s\.paletteBucket\) return paletteAt\(s\.stops, clamped\);/);
  assert.match(mod, /\(ts - s\.lastCanvasTs\) >= 15/, '高刷屏下 2D Canvas 点阵应节流到约 60fps 避免拖垮主线程');
  // 快速连点：从当前视觉位置续走，不回跳
  assert.match(mod, /s\.from = clamp\(readThumbProgress\(\), 0, 1\);/);
  assert.match(mod, /s\.progress = s\.from;/);
  // 拖动接管时先定格合成线程动画
  assert.match(mod, /if \(s\.thumbAnim\) \{\s*const visual = readThumbProgress\(\);/);
  // 宿主容器 / 阴影层背景全透明（胶囊外围不得出现矩形底色）
  assert.ok(mod.includes('background: transparent; border: none; contain: none; }'), '宿主容器背景必须透明');
  assert.ok(mod.includes('touch-action: none; background: transparent; }'), '.wrap 背景必须透明');
  assert.ok(mod.includes('will-change: transform; pointer-events: none; background: transparent; }'), '.anchor 背景必须透明');
  // 减少动态效果降级保留
  assert.match(mod, /if \(reducedMotion\(\)\) \{\s*stopThumbAnimation\(STOPS\[mode\]\);/);
});

test('主题开关：明暗罩层底色由宿主真实底色推导（保留色相、压到目标明度）', () => {
  const mod = loadThemeModule();
  assert.equal(typeof mod.resolveWashBackgroundForTarget, 'function');
  // 无 DOM 环境下安全回退常量，不抛错
  const fallback = mod.resolveWashBackgroundForTarget(null, 'light');
  assert.match(fallback, /^#f7f7f8$|^rgb/);
  const fallbackDark = mod.resolveWashBackgroundForTarget(null, 'dark');
  assert.match(fallbackDark, /^#181818$|^rgb/);
});

// =========================================================================
// 任务 2：粒子「虚变实」交叉溶解
// =========================================================================
test('粒子组字：两级显形（微虚 → 实字）+ 粒子同步衰减，参数严格早于旧的 0.86 一次性硬化点', () => {
  const P = require('../src/renderer/next-prompt-particles');
  assert.ok(P.CRYSTAL_START_RATIO < P.CRYSTAL_FULL_RATIO, '先起显再补满');
  assert.ok(P.CRYSTAL_FULL_RATIO < 0.86, `补满必须早于旧的 0.86 硬切点：${P.CRYSTAL_FULL_RATIO}`);
  assert.ok(P.CRYSTAL_START_RATIO > 0.3, '起显不能过早，否则粒子还在飞行就显字');
  assert.ok(P.CRYSTAL_INITIAL_BLUR_PX <= 2.4, `初始模糊半径必须下调（旧值 4px 过硬）：${P.CRYSTAL_INITIAL_BLUR_PX}`);
  assert.ok(P.HANDOVER_SEC > 0.2, '交叉溶解窗口需覆盖粒子落地与字形淡入');
  assert.ok(P.HANDOFF_ALIGN_MS >= 120, '交接对齐过渡需足够长，避免一帧切换');
  // CSS：两级类名 + 更柔和的缓动（无过冲 bezier），并保留 reduced-motion 直出
  assert.match(P.PARTICLE_CSS, /\.is-crystallizing \{ opacity: \.46; filter: blur\(1\.05px\); \}/);
  assert.match(P.PARTICLE_CSS, /\.is-crystallized \{ opacity: 1; filter: blur\(0\); \}/);
  assert.match(P.PARTICLE_CSS, /transition: opacity 300ms cubic-bezier\(\.33,\.05,\.28,1\), filter 360ms cubic-bezier\(\.33,\.05,\.28,1\);/);
  assert.ok(!/blur\(4px\)/.test(P.PARTICLE_CSS), '旧的 4px 硬模糊必须移除');
  assert.match(P.PARTICLE_CSS, /prefers-reduced-motion: reduce/);
  // 粒子在飞行后段提前衰减、落地按同一进度让位给字形
  const src = readUtf8('src/renderer/next-prompt-particles.js');
  assert.match(src, /1 - 0\.5 \* smoothstep\(0\.56, 1, p\.u\)/, '飞行后段必须提前平滑衰减');
  assert.match(src, /alpha = 0\.62 \* pulse \* \(1 - 0\.9 \* fade\);/, '落地态按字形进度反向衰减');
  assert.match(src, /const fade = revealAt == null \? 0 : smoothstep\(0, 1, clamp\(\(sim\.t - revealAt\) \/ HANDOVER_SEC, 0, 1\)\);/);
});

test('粒子组字：交接前对齐真实草稿的排版/颜色，交接后清理内联样式（不留透明度或颜色卡死）', () => {
  const src = readUtf8('src/renderer/next-prompt-particles.js');
  assert.match(src, /const alignGhostForHandoff = \(\) => \{/);
  assert.match(src, /syncAlignedInlineGhostGeometry\(ghostEl, editor, ghostEl\.parentElement, win\)/);
  assert.match(src, /textEl\.style\.transition = `color \$\{HANDOFF_ALIGN_MS\}ms cubic-bezier\(\.33,\.05,\.28,1\), opacity \$\{HANDOFF_ALIGN_MS\}ms cubic-bezier\(\.33,\.05,\.28,1\)`;/);
  assert.match(src, /textEl\.style\.color = targetColor;/);
  // 顺序：handoff（写入草稿）只在对齐完成后才被调用
  const finishBody = src.slice(src.indexOf('const finish = (completed) => {'), src.indexOf('const frame = (ts) => {'));
  assert.match(finishBody, /const handoff = \(\) => \{[\s\S]*?opts\.onDone[\s\S]*?\};/);
  assert.match(finishBody, /if \(!alignGhostForHandoff\(\)\) \{ handoff\(\); return; \}\s*setTimeout\(handoff, HANDOFF_ALIGN_MS\);/);
  // restoreText 必须清掉交接时写入的内联样式
  assert.match(src, /textEl\.style\.transition = '';/);
  assert.match(src, /textEl\.style\.color = '';/);
  assert.match(src, /textEl\.style\.fontWeight = '';/);
  // 取消路径仍立即还原文字（不等待对齐）
  assert.match(src, /if \(!completed\) \{ restoreText\(\); reveal\(\); return; \}/);
  // 接受预测时由调用方实时解析真实编辑器并 0ms 同步交接写入草稿
  const np = readUtf8('src/renderer/next-prompt.js');
  assert.match(np, /const targetEd = resolveComposerEditorEl\(liveComp\);/);
  assert.match(np, /return acceptNextPromptIntoComposer\(liveComp\);/);
});

test('提醒：逐轮额度历史序列化仍使用脱敏白名单（的持久化契约未被本轮改动破坏）', () => {
  const out = TQ.serializeTaskQuotaHistoryEntry({
    taskId: 's::user_1',
    windows: { '5h': { status: 'observed', deltaPp: 2.5 } },
    email: 'leak@example.com',
    accessToken: 'SECRET'
  });
  assert.equal(out.email, undefined);
  assert.equal(out.accessToken, undefined);
  assert.equal(out.windows['5h'].deltaPp, 2.5);
});

test('浅色模式下胶囊开关显式覆盖旧版黑色对勾并保持弹性胶囊造型（不影响普通复选框）', () => {
  const css = readUtf8('src/renderer/styles.css');
  assert.match(css, /:host\(\[data-theme="light"\]\)[\s\S]{0,220}input\[type="checkbox"\]:not\(\.ctx-toggle-input,\s*\.ctx-speed-rank-check\)/);
  assert.match(css, /:host\(\[data-panel-tone="light"\]\)[\s\S]{0,220}input\[type="checkbox"\]:not\(\.ctx-toggle-input,\s*\.ctx-speed-rank-check\)/);
  assert.match(css, /background-image:\s*none;/);
});

test('左上角主题开关改为合成层 CSS rotation，完全移除 24/7 常驻 --glow-angle rAF 写入循环', () => {
  const src = readUtf8('src/renderer/theme-tri-switch.js');
  assert.match(src, /@keyframes agTriGlowSpin/);
  assert.match(src, /transform:\s*rotate\(/);
  assert.ok(!/--glow-angle/.test(src), '不得回退到逐帧改写 --glow-angle CSS 变量的高耗重栅格化路径');
  assert.ok(!/function idleFlow\(/.test(src), '空闲态不得常驻 rAF 循环空转');
});

test('主题开关：parseColor 拒绝透明色 rgba(0, 0, 0, 0)，buildStops 护栏确保浅色不现黑块、深色不现白块', () => {
  const mod = loadThemeModule();
  assert.equal(mod.parseColor('rgba(0, 0, 0, 0)'), null, '透明菜单行背景不得被解析为纯黑 [0,0,0,0]');
  assert.equal(mod.parseColor('rgba(255, 255, 255, 0)'), null);
  assert.equal(mod.parseColor('#0000'), null);
  assert.equal(mod.parseColor('color(srgb 0 0 0 / 0)'), null);
  assert.deepEqual(mod.parseColor('rgb(244, 244, 245)'), [244, 244, 245, 1]);
  assert.deepEqual(mod.parseColor('hsl(240, 5%, 96%)'), [244, 244, 245, 1]);

  const lum = (rgb) => {
    const ch = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.722 * 0 + 0.0722 * ch(rgb[2]);
  };
  // 浅色系统下即使传入错误深色 surface，护栏仍保证中间档（跟随系统）轨道与滑块为浅色协调配色
  const lightStops = mod.buildStops({
    surface: [20, 20, 22, 1], bg: [255, 255, 255, 1], fg: [24, 24, 27, 1],
    border: [0, 0, 0, 0.1], accent: [50, 116, 246, 1], isLight: true
  });
  const lightAuto = mod.paletteAt(lightStops, 0.5);
  assert.ok(lum(lightAuto.track) > 0.7, `浅色跟随系统轨道必须为浅色，实际=${lightAuto.track.join(',')}`);
  assert.ok(lum(lightAuto.thumb) > 0.9, `浅色跟随系统滑块必须为浅色，实际=${lightAuto.thumb.join(',')}`);

  // 深色系统下即使传入浅色 surface，护栏仍保证中间档（跟随系统）轨道与滑块为深色协调配色
  const darkStops = mod.buildStops({
    surface: [245, 245, 247, 1], bg: [24, 24, 24, 1], fg: [244, 244, 245, 1],
    border: [255, 255, 255, 0.1], accent: [120, 73, 209, 1], isLight: false
  });
  const darkAuto = mod.paletteAt(darkStops, 0.5);
  assert.ok(lum(darkAuto.track) < 0.12, `深色跟随系统轨道必须为深色，实际=${darkAuto.track.join(',')}`);
  assert.ok(lum(darkAuto.thumb) < 0.2, `深色跟随系统滑块必须为深色，实际=${darkAuto.thumb.join(',')}`);
});

test('日常主界面循环动效完整恢复：主题流光、沙漏翻转、速度表待机微摆、缩小后就绪灯轻呼吸与状态胶囊循环微动效均常驻且隐藏暂停', () => {
  const triSrc = readUtf8('src/renderer/theme-tri-switch.js');
  assert.match(triSrc, /\.bloom::before,\s*\.halo::before,\s*\.crisp::before,\s*\.reflect::before\s*\{[\s\S]{0,120}animation:\s*agTriGlowSpin\s+3\.6s\s+linear\s+infinite/, '三态主题开关当前选中项流光应常态播放，而非仅悬停');
  assert.match(triSrc, /:host\(\[data-page-hidden="true"\]\)\s*\.bloom::before[\s\S]{0,400}animation-play-state:\s*paused\s*!important/, '三态主题开关在页面隐藏时应暂停动画');

  const mtbSrc = readUtf8('src/renderer/morph-indicator-toolbar.js');
  assert.match(mtbSrc, /@keyframes\s+ag-v2-mtb-hg-flip/, '五槽位胶囊沙漏应具备持续翻转关键帧');
  assert.match(mtbSrc, /@keyframes\s+ag-v2-mtb-needle-idle/, '五槽位胶囊速度表应具备待机微摆关键帧');
  assert.match(mtbSrc, /ag-v2-mtb-needle-idle-sway/, '速度表指针应采用外层真实角度 + 内层微摆分离结构');
  assert.match(mtbSrc, /\.ag-v2-mtb-root\[data-page-hidden="true"\]\s*\*/, '五槽位胶囊在页面隐藏时应暂停动画');

  const mainSrc = readUtf8('src/renderer/main.js');
  assert.match(mainSrc, /#composer-status-bar\s+\.csb-status-dot\s*\{[\s\S]{0,160}width:\s*5px\s*!important;[\s\S]{0,60}height:\s*5px\s*!important;/, '就绪指示灯实心点应从 7px 收小一档到 5px');
  assert.match(mainSrc, /#composer-status-bar\s+\.csb-status-dot\.is-idle\s*\{[\s\S]{0,220}box-shadow:\s*0\s+0\s+0\s+1\.5px\s+rgba\(52,\s*211,\s*153,\s*0\.24\)\s*!important;[\s\S]{0,160}animation:\s*agCsbBreath\s+2\.6s\s+ease-in-out\s+infinite\s*!important;/, '就绪指示灯应恢复轻呼吸并收小外圈光晕');
  assert.match(mainSrc, /html\[data-ag-idle-sleep="true"\]\s+#composer-status-bar\s+\.csb-status-dot\.is-idle[\s\S]{0,220}animation:\s*none\s*!important;[\s\S]{0,80}opacity:\s*1\s*!important;/, '30 秒无操作休眠时应停止空闲圆点呼吸并停在满亮状态');
  assert.match(mainSrc, /#composer-status-bar\[data-page-hidden="true"\]\s+\.csb-status-dot[\s\S]{0,160}animation-play-state:\s*paused\s*!important;/, '页面隐藏时应暂停就绪灯呼吸');

  const spSrc = readUtf8('src/renderer/status-pill.js');
  assert.match(spSrc, /const\s+animStr\s*=\s*motionAllowed\s*\?\s*'true'\s*:\s*'false'/, '状态胶囊 animate:false 不得关闭日常循环微动效 data-animated');
  assert.match(spSrc, /\.ag-status-pill-host\[data-page-hidden="true"\]\s*\*/, '状态胶囊在页面隐藏时应暂停动画');

  const stylesCss = readUtf8('src/renderer/styles.css');
  assert.match(stylesCss, /:host\(\[data-page-hidden="true"\]\)\s*\*/, '主宿主样式应仅在页面隐藏或市场页覆盖时暂停动画，前台失焦不僵死');
});
