'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

function execFileAsync(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve(stdout);
    });
  });
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function buildI18nBundleScript() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  return i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
    + '\nwindow.__TEST_I18N__ = { tForLang, t, PANEL_I18N };\n';
}

test('社区回帖输入框顶部 2x5 极简裸点阵拉伸把手静态契约与 21 国多语言校验', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  assert.match(src, /COMPOSER_HEIGHT:\s*'ag_cl_composer_height_v1'/, '必须使用持久化键 ag_cl_composer_height_v1');
  assert.match(src, /data-testid.*ag-cl-composer-resize-grip/, '必须提供 data-testid="ag-cl-composer-resize-grip"');
  assert.match(src, /data-testid.*ag-cl-composer-expand-toggle/, '必须提供工具栏右侧展开按钮 data-testid="ag-cl-composer-expand-toggle"');
  assert.match(src, /resize:\s*none\s*!important/, 'textarea.ag-cl-md-editor 必须禁用原生右下角 resize 角标');
  assert.match(src, /\.ag-cl-composer-resize-grip\s*\{[^}]*cursor:\s*ns-resize/, '把手必须使用 cursor: ns-resize');
  assert.match(src, /\.ag-cl-composer-resize-dots[\s\S]*opacity:\s*0\.52/, '常态点阵透明度必须为 0.52');
  assert.match(src, /scale\(1\.08\)/, '悬浮态点阵必须放大至 scale(1.08)');
  assert.match(src, /scale\(0\.93\)/, '按压与拖拽态点阵必须微缩至 scale(0.93)');

  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  for (const key of [
    'communityLounge.composerResizeAria',
    'communityLounge.composerExpandAria',
    'communityLounge.composerRestoreAria'
  ]) {
    assert.ok(i18nSrc.includes(`"${key}"`), `i18n.js 必须包含 ${key}`);
  }
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.ok(localeFiles.length >= 18, '应存在全部 18 个扩展语言包');
  for (const f of localeFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, f), 'utf8'));
    assert.ok(typeof data['communityLounge.composerResizeAria'] === 'string' && data['communityLounge.composerResizeAria'].trim().length > 0, `${f} 缺少 composerResizeAria`);
    assert.ok(typeof data['communityLounge.composerExpandAria'] === 'string' && data['communityLounge.composerExpandAria'].trim().length > 0, `${f} 缺少 composerExpandAria`);
    assert.ok(typeof data['communityLounge.composerRestoreAria'] === 'string' && data['communityLounge.composerRestoreAria'].trim().length > 0, `${f} 缺少 composerRestoreAria`);
  }
});

test('Chromium E2E：2x5 极简裸点阵结构、向上拉伸 +90px、边界夹紧、持久化、双击还原 78px 与工具栏一键展开 240px <-> 78px', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('No Chromium/Edge executable available');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-composer-bare-dot-grip-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { } });

  const i18nScript = buildI18nBundleScript();
  const loungeSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  const htmlFile = path.join(tmp, 'test.html');
  // Keep the full locale bundle out of --dump-dom output.
  fs.writeFileSync(path.join(tmp, 'fixture-i18n.js'), i18nScript, 'utf8');
  fs.writeFileSync(path.join(tmp, 'community-lounge.js'), loungeSrc, 'utf8');

  fs.writeFileSync(htmlFile, `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #141517; color: #e5e7eb; font-family: system-ui, sans-serif; }
    aside { position: fixed; left: 0; top: 0; bottom: 0; width: 248px; background: #18191c; }
    main { position: fixed; left: 248px; top: 0; right: 0; bottom: 0; }
  </style>
</head>
<body class="dark">
  <aside data-testid="left-sidebar">
    <div data-ag-sidebar-insights-row="true">
      <button id="ag-sidebar-insights-btn" type="button">Insights</button>
    </div>
  </aside>
  <main data-testid="conversation-view"></main>
  <script src="fixture-i18n.js"></script>
  <script src="community-lounge.js"></script>
  <script>
    (async () => {
      const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
      // --dump-dom can advance virtual time while the compositor is idle.
      // Keep the same two-frame wait as the lounge tests, with a bounded fallback.
      const waitFrame = async () => {
        for (let i = 0; i < 2; i++) {
          await new Promise(resolve => {
            const frame = requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
            const timer = setTimeout(() => { cancelAnimationFrame(frame); resolve(); }, 50);
          });
        }
      };

      localStorage.removeItem('ag_cl_composer_height_v1');

      const mockThreads = [
        {
          number: 161,
          kind: 'issue',
          state: 'open',
          rawState: 'open',
          title: 'Community General Lounge',
          body: 'General lounge opening post.',
          markdownBody: 'General lounge opening post.',
          author: 'elviscjn-cjn',
          authorAssociation: 'OWNER',
          labels: [],
          commentsCount: 1,
          reactionsCount: 4,
          reactions: { '+1': 4 },
          createdAt: new Date(Date.now() - 86400_000).toISOString(),
          updatedAt: new Date(Date.now() - 60_000).toISOString(),
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
        }
      ];

      const mockTransport = {
        invoke: async (route, body) => {
          if (route === '/community-lounge-feed') {
            return {
              ok: true,
              threads: mockThreads,
              recentComments: [],
              openIssuesCount: 1,
              openPrsCount: 0,
              thread: mockThreads[0],
              comments: [
                {
                  id: 990001,
                  commentId: 990001,
                  threadNumber: 161,
                  author: 'tester',
                  body: 'Sample comment',
                  markdownBody: 'Sample comment',
                  createdAt: new Date().toISOString(),
                  reactions: { '+1': 1 }
                }
              ],
              totalComments: 1,
              authReady: true,
              authLogin: 'tester'
            };
          }
          return { ok: true };
        }
      };

      const ctrl = window.AGCommunityLounge.createCommunityLoungeController({
        doc: document,
        win: window,
        storage: window.localStorage,
        lang: 'zh-CN',
        t: (k, v) => window.__TEST_I18N__.tForLang('zh-CN', k, v),
        getHostTransport: () => mockTransport
      });

      ctrl.syncMount();
      ctrl.openFullPage();
      await waitFrame();

      const page = document.getElementById('ag-community-lounge-page');
      assert(page && !page.hidden, '社区独立页必须已打开');

      const composer = page.querySelector('.ag-cl-composer.is-rich');
      assert(composer, '全屏富文本回帖框必须存在');

      const grip = composer.querySelector('[data-testid="ag-cl-composer-resize-grip"]');
      assert(grip, '顶部拉伸把手必须存在');
      assert(composer.firstElementChild === grip, '拉伸把手必须位于 .ag-cl-composer.is-rich 最顶部');
      assert(grip.getAttribute('role') === 'separator', 'role 必须为 separator');
      assert(grip.getAttribute('aria-orientation') === 'horizontal', 'aria-orientation 必须为 horizontal');

      const gripStyle = getComputedStyle(grip);
      assert(gripStyle.cursor === 'ns-resize', '把手 cursor 必须为 ns-resize，实得: ' + gripStyle.cursor);
      assert(gripStyle.backgroundColor === 'rgba(0, 0, 0, 0)', '把手必须无实心胶囊背景色，实得: ' + gripStyle.backgroundColor);

      const dotSvg = grip.querySelector('svg.ag-cl-composer-resize-dots');
      assert(dotSvg && dotSvg.getAttribute('viewBox') === '0 0 28 10', '裸点阵 SVG viewBox 必须为 0 0 28 10');
      const circles = Array.from(dotSvg.querySelectorAll('circle'));
      assert(circles.length === 10, '裸点阵必须包含 10 个圆点（2 排 x 5 列），实得: ' + circles.length);
      const xs = [...new Set(circles.map((c) => Number(c.getAttribute('cx'))))].sort((a, b) => a - b);
      const ys = [...new Set(circles.map((c) => Number(c.getAttribute('cy'))))].sort((a, b) => a - b);
      assert(JSON.stringify(xs) === JSON.stringify([4, 9, 14, 19, 24]), '列 X 坐标必须为 [4,9,14,19,24]，实得: ' + JSON.stringify(xs));
      assert(JSON.stringify(ys) === JSON.stringify([2.8, 7.2]), '排 Y 坐标必须为 [2.8,7.2]，实得: ' + JSON.stringify(ys));
      assert(circles.every((c) => c.getAttribute('r') === '1.25' && c.getAttribute('fill') === 'currentColor'), '每个圆点必须 r=1.25 且 fill=currentColor');

      const ta = composer.querySelector('textarea.ag-cl-md-editor');
      const preview = composer.querySelector('[data-ag-composer-preview="true"]');
      assert(ta && preview, 'textarea 与 previewBox 必须存在');
      assert(getComputedStyle(ta).resize === 'none', 'textarea 必须禁用原生 resize，实得: ' + getComputedStyle(ta).resize);
      assert(ta.style.height === '78px', '初始默认高度必须为 78px，实得: ' + ta.style.height);
      assert(preview.style.minHeight === '78px', 'previewBox 初始 minHeight 必须同步为 78px');

      // 1. 向上拖动 90px -> 78 + 90 = 168px 并持久化
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientY: 600 }));
      assert(composer.classList.contains('is-resizing'), '拖拽中必须给 form 添加 .is-resizing 类');
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientY: 510 }));
      await waitFrame();
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientY: 510 }));
      assert(!composer.classList.contains('is-resizing'), '松手后必须移除 .is-resizing 类');
      assert(ta.style.height === '168px', '向上拖动 90px 后高度必须精确为 168px，实得: ' + ta.style.height);
      assert(preview.style.minHeight === '168px', '预览区 minHeight 必须同步为 168px');
      assert(localStorage.getItem('ag_cl_composer_height_v1') === '168', '拖拽后高度必须持久化至 localStorage，实得: ' + localStorage.getItem('ag_cl_composer_height_v1'));

      // 2. 边界夹紧验证：向下猛拉超过下限 -> 夹紧在 60px
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2, clientY: 500 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 2, clientY: 950 }));
      await waitFrame();
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, clientY: 950 }));
      assert(ta.style.height === '60px', '向下越界拖拽必须夹紧至最小高度 60px，实得: ' + ta.style.height);

      // 3. 边界夹紧验证：向上猛拉超过上限 -> 夹紧在 dynamic maxH (<= 520, >= 160)
      const rightCol = page.querySelector('.ag-cl-hub-right');
      const expectedMaxH = Math.max(160, Math.min(520, Math.floor((rightCol.getBoundingClientRect().height || window.innerHeight || 720) * 0.65)));
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 3, clientY: 600 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 3, clientY: -400 }));
      await waitFrame();
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 3, clientY: -400 }));
      assert(ta.style.height === expectedMaxH + 'px', '向上越界拖拽必须夹紧至动态 maxH=' + expectedMaxH + 'px，实得: ' + ta.style.height);

      // 4. 双击把手一键还原默认 78px 并清除自定义高度记录
      grip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      assert(ta.style.height === '78px', '双击把手必须一键还原默认 78px，实得: ' + ta.style.height);
      assert(localStorage.getItem('ag_cl_composer_height_v1') === null, '双击还原后必须清除 localStorage 自定义高度记录');

      // 5. 工具栏右侧对角展开/还原快捷按钮一键切换 240px <-> 78px
      const expandBtn = composer.querySelector('[data-testid="ag-cl-composer-expand-toggle"]');
      assert(expandBtn, '工具栏最右侧必须存在展开/还原按钮');
      const toolbar = composer.querySelector('.ag-cl-editor-toolbar');
      assert(toolbar && toolbar.lastElementChild === expandBtn, '展开/还原按钮必须位于工具栏最末端');
      expandBtn.click();
      assert(ta.style.height === '240px', '首次点击展开按钮必须切换至 240px，实得: ' + ta.style.height);
      assert(expandBtn.getAttribute('aria-pressed') === 'true', '展开态 aria-pressed 必须为 true');
      assert(localStorage.getItem('ag_cl_composer_height_v1') === '240', '展开态高度 240 必须持久化');
      expandBtn.click();
      assert(ta.style.height === '78px', '再次点击展开按钮必须还原至 78px，实得: ' + ta.style.height);
      assert(expandBtn.getAttribute('aria-pressed') === 'false', '还原态 aria-pressed 必须为 false');

      // 6. 验证跨实例持久化恢复
      localStorage.setItem('ag_cl_composer_height_v1', '196');
      ctrl.destroy();
      const ctrl2 = window.AGCommunityLounge.createCommunityLoungeController({
        doc: document,
        win: window,
        storage: window.localStorage,
        lang: 'en',
        t: (k, v) => window.__TEST_I18N__.tForLang('en', k, v),
        getHostTransport: () => mockTransport
      });
      ctrl2.syncMount();
      ctrl2.openFullPage();
      await waitFrame();
      const ta2 = document.querySelector('#ag-community-lounge-page textarea.ag-cl-md-editor');
      assert(ta2 && ta2.style.height === '196px', '重建实例后必须自动恢复持久化高度 196px，实得: ' + (ta2 && ta2.style.height));
      ctrl2.destroy();

      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`, 'utf8');

  const dom = await execFileAsync(browser, [
    '--headless=new',
    '--no-first-run',
    '--disable-gpu',
    '--no-proxy-server',
    '--window-size=1280,820',
    '--user-data-dir=' + path.join(tmp, 'prof'),
    '--virtual-time-budget=15000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
  assert.ok(body === 'PASS', `Chromium E2E 失败: ${body.slice(0, 1024)}`);
});
