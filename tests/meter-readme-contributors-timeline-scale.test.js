'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'docs', 'assets');

const README_SPECS = [
  {
    relPath: 'README.md',
    assetPrefix: 'docs/assets/'
  },
  {
    relPath: 'docs/readme/README.en.md',
    assetPrefix: '../assets/'
  },
  {
    relPath: 'docs/readme/README.zh-CN.md',
    assetPrefix: '../assets/'
  }
];

const AMBER_HEX_RE = /#(?:fde68a|f59e0b|fbbf24|fcd34d|b45309|d97706|fef3c7|fffbeb)/i;

function assertXmlTagsBalanced(svgText, label) {
  assert.ok(svgText.startsWith('<svg '), `${label}: must start with <svg`);
  assert.ok(svgText.trimEnd().endsWith('</svg>'), `${label}: must end with </svg>`);
  assert.doesNotMatch(svgText, /<script\b/i, `${label}: must not contain <script>`);
  assert.doesNotMatch(svgText, /<foreignObject\b/i, `${label}: must not contain <foreignObject>`);
  assert.doesNotMatch(svgText, /\bhref=["']https?:\/\//i, `${label}: must not embed external URLs`);

  // 移除注释、style 内容与自闭合标签后验证开闭标签栈平衡
  const stripped = svgText
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '');
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)(\s[^<>]*?)?(\/?)>/g;
  let m;
  while ((m = tagRe.exec(stripped)) !== null) {
    const [, isClose, tagName, , selfClose] = m;
    if (selfClose === '/') continue;
    if (isClose) {
      const top = stack.pop();
      assert.equal(top, tagName, `${label}: mismatched closing tag </${tagName}> (expected </${top}>)`);
    } else {
      stack.push(tagName);
    }
  }
  assert.equal(stack.length, 0, `${label}: unclosed XML tags remain: ${stack.join(', ')}`);
}

function extractContributorsTable(markdown) {
  const headingMatch = markdown.match(/^##\s+(?:Contributors|贡献者与参与共建)\r?\n[\s\S]*?(?=^##\s+|\Z)/m);
  assert.ok(headingMatch, 'Contributors section heading must exist');
  const tableMatch = headingMatch[0].match(/<table><tr>[\s\S]*?<\/tr><\/table>/);
  assert.ok(tableMatch, 'Contributors section must contain single-row <table><tr>...</tr></table>');
  return tableMatch[0];
}

function findLocalChromiumBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

test('5-segment dark & light timeline SVGs exist, are valid XML, aligned on axis Y, and meet large-font specs', () => {
  const axisYValues = new Set();

  // 兼顾旧引用的整卷 SVG 也应同步存在
  for (const legacyName of ['contributors-timeline-dark.svg', 'contributors-timeline-light.svg']) {
    const legacyPath = path.join(ASSETS_DIR, legacyName);
    assert.ok(fs.existsSync(legacyPath), `${legacyName} must exist for backward compatibility`);
    assert.ok(fs.statSync(legacyPath).size > 10000, `${legacyName} must be non-empty`);
  }

  for (let seg = 1; seg <= 5; seg++) {
    for (const theme of ['dark', 'light']) {
      const fileName = `contributors-timeline-s${seg}-${theme}.svg`;
      const fullPath = path.join(ASSETS_DIR, fileName);
      assert.ok(fs.existsSync(fullPath), `${fileName} must exist`);
      const svg = fs.readFileSync(fullPath, 'utf8');

      assertXmlTagsBalanced(svg, fileName);
      assert.match(svg, /viewBox="0 0 920 500"/, `${fileName}: must use viewBox="0 0 920 500"`);

      // 中央主时间轴轨道 y 坐标 5 段一致且粗 3px
      const axisMatch = svg.match(/<g class="main-axis-layer" data-axis-y="(\d+)">/);
      assert.ok(axisMatch, `${fileName}: must declare data-axis-y on main-axis-layer`);
      axisYValues.add(Number(axisMatch[1]));
      assert.match(svg, /stroke-width="3"/, `${fileName}: main axis rail must be 3px thick`);

      // 所有文本字号均 >= 12
      const fontSizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((x) => Number(x[1]));
      assert.ok(fontSizes.length > 10, `${fileName}: must render multiple text elements`);
      for (const fsVal of fontSizes) {
        assert.ok(fsVal >= 12, `${fileName}: font-size ${fsVal} is below minimum 12px`);
      }

      // 贡献者 @用户名 全部 >= 15 Bold
      const loginTags = [...svg.matchAll(/<text class="card-login"[^>]*>/g)].map((x) => x[0]);
      assert.ok(loginTags.length >= 6, `${fileName}: must render at least 6 contributor cards`);
      for (const tag of loginTags) {
        const sizeM = tag.match(/font-size="([\d.]+)"/);
        assert.ok(sizeM && Number(sizeM[1]) >= 15, `${fileName}: card-login font-size must be >= 15px (${tag})`);
        assert.match(tag, /font-weight="700"/, `${fileName}: card-login must be Bold`);
      }

      // 圆形头像尺寸 42px ~ 46px
      const avatarImgs = [...svg.matchAll(/<image\b[^>]*width="(\d+)"[^>]*height="(\d+)"[^>]*>/g)];
      assert.equal(avatarImgs.length, loginTags.length, `${fileName}: every contributor card must have an avatar image`);
      for (const imgM of avatarImgs) {
        const w = Number(imgM[1]);
        const h = Number(imgM[2]);
        assert.ok(w >= 42 && w <= 46 && h >= 42 && h <= 46, `${fileName}: avatar size ${w}x${h} must be 42~46px`);
      }

      // 底部日期刻度 13.5px Bold
      assert.match(svg, /<g class="bottom-date-axis">[\s\S]*font-size="13\.5" font-weight="700"/, `${fileName}: bottom date ticks must be 13.5px Bold`);

      // 第 5 段必须包含压轴邀请卡片
      if (seg === 5) {
        assert.ok(svg.includes('Awaiting Your PR'), `${fileName}: segment 5 must contain Awaiting Your PR`);
        assert.ok(svg.includes('期待你的贡献'), `${fileName}: segment 5 must contain 期待你的贡献`);
        assert.ok(svg.includes('CONTRIBUTING.md'), `${fileName}: segment 5 must guide to CONTRIBUTING.md`);
      }
    }
  }

  assert.equal(axisYValues.size, 1, `All 5 segments must share identical axis Y coordinate, got: ${[...axisYValues].join(', ')}`);
});

test('all latest external contributors are included and strictly only >5 PR contributors use Amber Gold highlight', () => {
  for (const theme of ['dark', 'light']) {
    const allCards = new Map();

    for (let seg = 1; seg <= 5; seg++) {
      const svg = fs.readFileSync(path.join(ASSETS_DIR, `contributors-timeline-s${seg}-${theme}.svg`), 'utf8');
      const cardRe = /<g class="contrib-card" data-login="([^"]+)" data-prs="(\d+)" data-tier="(amber|cyan)">([\s\S]*?)<\/g>(?=\s*(?:<g class="contrib-card"|<\/g>))/g;
      let m;
      while ((m = cardRe.exec(svg)) !== null) {
        const [, login, prsRaw, tier, inner] = m;
        const prs = Number(prsRaw);
        assert.ok(!allCards.has(login), `Duplicate contributor card @${login} in ${theme}`);
        allCards.set(login, { prs, tier, inner });

        if (prs > 5) {
          assert.equal(tier, 'amber', `${theme} @${login} (${prs} PRs > 5) must use amber tier`);
          assert.ok(inner.includes(`★ ${prs} PRs`), `${theme} @${login} must display ★ ${prs} PRs amber badge`);
          assert.match(inner, AMBER_HEX_RE, `${theme} @${login} must include amber highlight colors`);
        } else {
          assert.equal(tier, 'cyan', `${theme} @${login} (${prs} PRs <= 5) must use cyan tier`);
          assert.doesNotMatch(inner, /★\s*\d+\s*PRs/, `${theme} @${login} (<= 5 PRs) must not display amber star badge`);
          assert.doesNotMatch(inner, AMBER_HEX_RE, `${theme} @${login} (<= 5 PRs) must not use amber highlight colors`);
        }
      }
    }

    // 核对总人数及关键最新外部贡献者
    assert.ok(allCards.size >= 43, `${theme}: expected >= 43 external contributors, got ${allCards.size}`);
    assert.ok(allCards.has('buyaoqifiyiyi'), `${theme}: must include @buyaoqifiyiyi (PR #508)`);
    assert.ok(allCards.has('ruohaoli63'), `${theme}: must include @ruohaoli63 (PR #505)`);
    assert.ok(allCards.has('Hyshmily'), `${theme}: must include @Hyshmily (PR #481)`);
    assert.ok(allCards.get('Leon40818').prs >= 37, `${theme}: @Leon40818 should include latest PRs (#502/#504/#506)`);
    assert.equal(allCards.get('Blackwatch927').tier, 'amber', `${theme}: @Blackwatch927 (>5 PRs) must be amber`);
    assert.equal(allCards.get('NUTTCHGROUP').tier, 'amber', `${theme}: @NUTTCHGROUP (>5 PRs) must be amber`);
    assert.equal(allCards.get('AizawaHikaru233').tier, 'cyan', `${theme}: @AizawaHikaru233 (4 PRs <= 5) must stay cyan`);

    const amberLogins = [...allCards.entries()].filter(([, v]) => v.tier === 'amber').map(([k]) => k).sort();
    assert.deepEqual(amberLogins, ['Blackwatch927', 'Leon40818', 'NUTTCHGROUP']);
  }
});

test('all 3 README files use 5-column horizontal scroll table with dark/light <picture> and non-breaking width struts', () => {
  for (const spec of README_SPECS) {
    const absPath = path.join(ROOT_DIR, spec.relPath);
    const md = fs.readFileSync(absPath, 'utf8');
    const tableHtml = extractContributorsTable(md);

    const tdMatches = [...tableHtml.matchAll(/<td\b[^>]*valign="top"[^>]*>([\s\S]*?)<\/td>/g)];
    assert.equal(tdMatches.length, 5, `${spec.relPath}: must have exactly 5 <td valign="top"> cells`);

    tdMatches.forEach((tdMatch, idx) => {
      const segNum = idx + 1;
      const cell = tdMatch[1];
      const darkRel = `${spec.assetPrefix}contributors-timeline-s${segNum}-dark.svg`;
      const lightRel = `${spec.assetPrefix}contributors-timeline-s${segNum}-light.svg`;

      assert.ok(cell.includes(`media="(prefers-color-scheme: dark)" srcset="${darkRel}"`), `${spec.relPath} col ${segNum}: missing dark <source>`);
      assert.ok(cell.includes(`media="(prefers-color-scheme: light)" srcset="${lightRel}"`), `${spec.relPath} col ${segNum}: missing light <source>`);
      assert.ok(cell.includes('width="900"') && cell.includes('height="490"'), `${spec.relPath} col ${segNum}: <img> must specify width="900" height="490"`);

      // 验证磁盘相对路径真实存在
      const resolvedDark = path.resolve(path.dirname(absPath), darkRel);
      const resolvedLight = path.resolve(path.dirname(absPath), lightRel);
      assert.ok(fs.existsSync(resolvedDark), `${spec.relPath} col ${segNum}: missing ${resolvedDark}`);
      assert.ok(fs.existsSync(resolvedLight), `${spec.relPath} col ${segNum}: missing ${resolvedLight}`);

      // 验证不可折行撑杆（零普通空格，含足量 &#9472; 连续水平标尺）
      const strutMatch = cell.match(/<sub><code>([^<]+)<\/code><\/sub>/);
      assert.ok(strutMatch, `${spec.relPath} col ${segNum}: missing <sub><code> width strut`);
      const strutBody = strutMatch[1];
      assert.ok(!/ /.test(strutBody), `${spec.relPath} col ${segNum}: width strut must contain zero plain ASCII spaces`);
      const boxDrawCount = (strutBody.match(/&#9472;/g) || []).length;
      assert.ok(boxDrawCount >= 100, `${spec.relPath} col ${segNum}: width strut needs >= 100 &#9472; chars, got ${boxDrawCount}`);
    });
  }
});

test('GitHub .markdown-body (890px) real headless Chromium layout renders img height >= 450px and table.scrollWidth >= 4200px', (t) => {
  const browserBin = findLocalChromiumBinary();
  if (!browserBin) {
    t.skip('No local Chrome/Edge binary found for headless layout verification');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-timeline-layout-'));
  const userDataDir = path.join(tmpDir, 'profile');
  try {
    const readmeMd = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');
    let tableHtml = extractContributorsTable(readmeMd);
    // 将相对路径替换为绝对 file:/// URL 供无头渲染真实加载 5 张 SVG
    const assetsUrl = 'file:///' + ASSETS_DIR.replace(/\\/g, '/') + '/';
    tableHtml = tableHtml.replace(/docs\/assets\//g, assetsUrl);

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; padding: 0; background: #0d1117; }
  .markdown-body {
    width: 890px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
    font-size: 16px;
    line-height: 1.5;
    word-wrap: break-word;
  }
  .markdown-body table {
    border-spacing: 0;
    border-collapse: collapse;
    display: block;
    width: max-content;
    max-width: 100%;
    overflow: auto;
  }
  .markdown-body table td, .markdown-body table th {
    padding: 6px 13px;
    border: 1px solid #30363d;
  }
  .markdown-body img {
    max-width: 100%;
    box-sizing: content-box;
    height: auto;
  }
  .markdown-body code {
    padding: .2em .4em;
    margin: 0;
    font-size: 85%;
    white-space: break-spaces;
    background-color: rgba(110, 118, 129, .4);
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, Liberation Mono, monospace;
  }
  .markdown-body sub {
    font-size: 75%;
  }
</style>
</head>
<body>
  <div class="markdown-body">${tableHtml}</div>
  <pre id="metrics"></pre>
  <script>
    window.addEventListener('load', () => {
      const tbl = document.querySelector('.markdown-body table');
      const imgs = [...document.querySelectorAll('.markdown-body img')];
      const payload = {
        tableClientWidth: tbl.clientWidth,
        tableScrollWidth: tbl.scrollWidth,
        imgs: imgs.map((img) => ({
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          renderedWidth: Math.round(img.getBoundingClientRect().width),
          renderedHeight: Math.round(img.getBoundingClientRect().height)
        }))
      };
      document.getElementById('metrics').textContent = JSON.stringify(payload);
    });
  </script>
</body>
</html>`;

    const htmlPath = path.join(tmpDir, 'github-markdown-body.html');
    fs.writeFileSync(htmlPath, html, 'utf8');

    const dom = execFileSync(
      browserBin,
      [
        '--headless=new',
        '--no-first-run',
        '--disable-gpu',
        '--no-proxy-server',
        `--user-data-dir=${userDataDir}`,
        '--window-size=1280,900',
        '--virtual-time-budget=3000',
        '--dump-dom',
        'file:///' + htmlPath.replace(/\\/g, '/')
      ],
      { maxBuffer: 16 * 1024 * 1024, timeout: 25000 }
    ).toString('utf8');

    const m = dom.match(/<pre id="metrics">([\s\S]*?)<\/pre>/);
    assert.ok(m && m[1], 'Headless Chromium must output layout metrics');
    const metrics = JSON.parse(m[1]);

    assert.equal(metrics.imgs.length, 5, 'Must render all 5 timeline segment images');
    assert.ok(
      metrics.tableScrollWidth >= 4200,
      `Expected table.scrollWidth >= 4200px in 890px .markdown-body, got ${metrics.tableScrollWidth}px`
    );
    assert.ok(
      metrics.tableScrollWidth > metrics.tableClientWidth * 4,
      `Table must horizontally overflow for smooth scrolling (scrollWidth=${metrics.tableScrollWidth}, clientWidth=${metrics.tableClientWidth})`
    );

    metrics.imgs.forEach((info, i) => {
      assert.equal(info.complete, true, `Segment ${i + 1} img must finish loading`);
      assert.equal(info.naturalWidth, 920, `Segment ${i + 1} naturalWidth must be 920`);
      assert.equal(info.naturalHeight, 500, `Segment ${i + 1} naturalHeight must be 500`);
      assert.ok(
        info.renderedHeight >= 450,
        `Segment ${i + 1} rendered img height must be >= 450px (anti-compression), got ${info.renderedHeight}px`
      );
      assert.ok(
        info.renderedWidth >= 840,
        `Segment ${i + 1} rendered img width must be >= 840px, got ${info.renderedWidth}px`
      );
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
