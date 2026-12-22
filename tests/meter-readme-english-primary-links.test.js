'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DOCS_README_DIR = path.join(ROOT_DIR, 'docs', 'readme');

const EXPECTED_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'it', label: 'Italiano' },
  { code: 'ru', label: 'Русский' },
  { code: 'uk', label: 'Українська' },
  { code: 'ar', label: 'العربية' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'th', label: 'ไทย' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'pl', label: 'Polski' },
  { code: 'nb-NO', label: 'Norsk bokmål' }
];

function buildExpectedNav(isRoot, activeCode) {
  const render = ({ code, label }) => {
    if (code === activeCode) return `<b>${label}</b>`;
    if (isRoot) return `<a href="docs/readme/README.${code}.md">${label}</a>`;
    if (code === 'en') return `<a href="../../README.md">${label}</a>`;
    return `<a href="README.${code}.md">${label}</a>`;
  };
  const line1 = EXPECTED_LANGUAGES.slice(0, 10).map(render).join(' · ');
  const line2 = EXPECTED_LANGUAGES.slice(10).map(render).join(' · ');
  return [
    '<p align="center">',
    '  <sub>',
    `    ${line1}<br />`,
    `    ${line2}`,
    '  </sub>',
    '</p>'
  ].join('\n');
}

function isExternalOrAnchor(url) {
  const s = String(url || '').trim();
  return !s || /^(?:https?:|mailto:|tel:|data:|#|<https?:)/i.test(s);
}

function extractLocalRelativeRefs(markdown) {
  const refs = [];
  const parts = markdown.split(/(```[\s\S]*?```)/g);
  for (let i = 0; i < parts.length; i += 1) {
    if (i % 2 === 1) continue;
    const segment = parts[i];
    for (const m of segment.matchAll(/\b(href|src|srcset)="([^"]+)"/g)) {
      const attr = m[1];
      const rawVal = m[2].trim();
      if (attr === 'srcset') {
        for (const candidate of rawVal.split(',')) {
          const token = candidate.trim().split(/\s+/)[0];
          if (token && !isExternalOrAnchor(token)) {
            refs.push({ kind: 'srcset', raw: token });
          }
        }
      } else if (!isExternalOrAnchor(rawVal)) {
        refs.push({ kind: attr, raw: rawVal });
      }
    }
    for (const m of segment.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const rawVal = m[1].trim();
      if (!isExternalOrAnchor(rawVal)) {
        refs.push({ kind: 'markdown', raw: rawVal });
      }
    }
  }
  return refs;
}

test('根 README.md 为英文首选主文档，docs/readme/README.zh-CN.md 与 README.en.md 同步存在且首屏无残留火焰 Emoji', () => {
  const rootPath = path.join(ROOT_DIR, 'README.md');
  const zhPath = path.join(DOCS_README_DIR, 'README.zh-CN.md');
  const enCopyPath = path.join(DOCS_README_DIR, 'README.en.md');

  assert.equal(fs.existsSync(rootPath), true, '根目录 README.md 必须存在');
  assert.equal(fs.existsSync(zhPath), true, 'docs/readme/README.zh-CN.md 必须存在');
  assert.equal(fs.existsSync(enCopyPath), true, 'docs/readme/README.en.md 同步副本必须保留');

  const rootMd = fs.readFileSync(rootPath, 'utf8');
  const zhMd = fs.readFileSync(zhPath, 'utf8');
  const enCopyMd = fs.readFileSync(enCopyPath, 'utf8');

  assert.equal(rootMd.includes('\r\n'), false, '根 README.md 应保持纯 LF 换行');
  assert.equal(zhMd.includes('\r\n'), false, 'docs/readme/README.zh-CN.md 应保持纯 LF 换行');
  assert.equal(enCopyMd.includes('\r\n'), false, 'docs/readme/README.en.md 应保持纯 LF 换行');

  // 根 README.md 必须为英文主文档且首选顺序 English -> 简体中文
  assert.ok(rootMd.includes('<b>English</b> · <a href="docs/readme/README.zh-CN.md">简体中文</a>'), '根 README.md 顶部导航栏必须以 English 为首选并链接简体中文');
  assert.ok(!rootMd.includes('href="docs/readme/README.en.md"'), '根 README.md 不得重复出现第二个 English 链接');
  assert.ok(rootMd.includes('<h2 align="center">See what fills your context window</h2>'), '根 README.md 主标语必须为英文');

  // 简体中文版位于 docs/readme/README.zh-CN.md
  assert.ok(zhMd.includes('<a href="../../README.md">English</a> · <b>简体中文</b>'), 'README.zh-CN.md 顶部导航栏必须以 English 链接至根目录且自身加粗');
  assert.ok(zhMd.includes('<h2 align="center">看清每一轮请求占用了多少上下文</h2>'), 'README.zh-CN.md 主标语必须保留完整简体中文');

  // 英文同步副本位于 docs/readme/README.en.md
  assert.ok(enCopyMd.includes('<b>English</b> · <a href="README.zh-CN.md">简体中文</a>'), 'README.en.md 顶部导航栏必须以 English 加粗并链接同目录 README.zh-CN.md');

  // 首屏最新发版横幅不残留火焰 Emoji
  for (const [label, content] of [
    ['README.md', rootMd],
    ['docs/readme/README.zh-CN.md', zhMd],
    ['docs/readme/README.en.md', enCopyMd]
  ]) {
    const banner = content.match(/<!-- BEGIN_LATEST_RELEASE_MID -->[\s\S]*?<!-- END_LATEST_RELEASE_MID -->/);
    assert.ok(banner, `${label} 应包含发版横幅区块`);
    assert.equal(banner[0].includes('\u{1F525}'), false, `${label} 发版横幅不得残留火焰 Emoji`);
  }
});

test('全部 22 份 README 语言导航栏顺序严格统一（English 第 1、简体中文第 2）', () => {
  const docsFiles = fs.readdirSync(DOCS_README_DIR)
    .filter((f) => /^README\.[A-Za-z-]+\.md$/.test(f))
    .sort();
  assert.equal(docsFiles.length, EXPECTED_LANGUAGES.length, `docs/readme/ 下应恰好存在 ${EXPECTED_LANGUAGES.length} 份语言文档`);

  const expectedFileSet = new Set(EXPECTED_LANGUAGES.map((l) => `README.${l.code}.md`));
  for (const f of docsFiles) {
    assert.ok(expectedFileSet.has(f), `存在未登记的 README 语言文件: ${f}`);
  }

  const targets = [
    { rel: 'README.md', full: path.join(ROOT_DIR, 'README.md'), isRoot: true, code: 'en' },
    ...docsFiles.map((f) => ({
      rel: `docs/readme/${f}`,
      full: path.join(DOCS_README_DIR, f),
      isRoot: false,
      code: f.slice('README.'.length, -'.md'.length)
    }))
  ];
  assert.equal(targets.length, 22, '根 README.md 与 docs/readme/ 子文档总数必须为 22 份');

  for (const item of targets) {
    const content = fs.readFileSync(item.full, 'utf8');
    const navMatch = content.match(/<p align="center">\s*<sub>[\s\S]*?<\/sub>\s*<\/p>/);
    assert.ok(navMatch, `${item.rel} 缺少顶部语言导航栏`);
    const expectedNav = buildExpectedNav(item.isRoot, item.code);
    assert.equal(
      navMatch[0],
      expectedNav,
      `${item.rel} 语言导航栏与规范不一致`
    );
  }
});

test('全部 22 份 README 中的所有本地 href / src / srcset / Markdown 相对路径在磁盘上 100% 真实存在（0 死链）', () => {
  const docsFiles = fs.readdirSync(DOCS_README_DIR)
    .filter((f) => /^README\.[A-Za-z-]+\.md$/.test(f))
    .sort();

  const allReadmePaths = [
    path.join(ROOT_DIR, 'README.md'),
    ...docsFiles.map((f) => path.join(DOCS_README_DIR, f))
  ];
  assert.equal(allReadmePaths.length, 22);

  let totalChecked = 0;
  const broken = [];

  for (const fullPath of allReadmePaths) {
    const relFile = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
    const baseDir = path.dirname(fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const refs = extractLocalRelativeRefs(content);
    assert.ok(refs.length >= 20, `${relFile} 应包含至少 20 条本地相对引用（含语言栏与图标）`);

    for (const ref of refs) {
      const cleanRel = ref.raw.split('#')[0].split('?')[0];
      if (!cleanRel) continue;
      totalChecked += 1;
      const resolved = path.resolve(baseDir, cleanRel);
      const insideRepo = resolved === ROOT_DIR || resolved.startsWith(`${ROOT_DIR}${path.sep}`);
      if (!insideRepo || !fs.existsSync(resolved)) {
        broken.push(`${relFile} [${ref.kind}] "${ref.raw}" -> ${resolved}`);
      }
    }
  }

  assert.ok(totalChecked >= 400, `应校验全部 22 份 README 的相对链接（实际 ${totalChecked} 条）`);
  assert.deepEqual(broken, [], `发现 README 本地相对路径死链:\n${broken.join('\n')}`);
});

test('发布包与原生插件清单均包含英文主 README.md 与简体中文 README.zh-CN.md', () => {
  const packSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'package-release.js'), 'utf8');
  const nativeSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'native-plugin-installer.js'), 'utf8');

  assert.ok(packSrc.includes("'README.md'") && packSrc.includes("'README.zh-CN.md'") && packSrc.includes("'README.en.md'"));
  assert.ok(nativeSrc.includes("'README.md'") && nativeSrc.includes("'README.zh-CN.md'") && nativeSrc.includes("'README.en.md'"));
});
