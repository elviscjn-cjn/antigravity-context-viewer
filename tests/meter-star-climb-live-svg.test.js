'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'generate-star-climb-svg.mjs');
const WORKFLOW_PATH = path.join(ROOT_DIR, '.github', 'workflows', 'sync-star-climb-svg.yml');
const DARK_ASSET_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'star-climb-5000-dark.svg');
const LIGHT_ASSET_PATH = path.join(ROOT_DIR, 'docs', 'assets', 'star-climb-5000-light.svg');

function runGeneratorWithStars(stars, outDir) {
  const stdout = execFileSync(
    process.execPath,
    [SCRIPT_PATH, '--stars', String(stars), '--out-dir', outDir],
    { cwd: ROOT_DIR, encoding: 'utf8' }
  );
  const darkSvg = fs.readFileSync(path.join(outDir, 'star-climb-5000-dark.svg'), 'utf8');
  const lightSvg = fs.readFileSync(path.join(outDir, 'star-climb-5000-light.svg'), 'utf8');
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'star-meta.json'), 'utf8'));
  return { stdout: JSON.parse(stdout.trim()), darkSvg, lightSvg, meta };
}

function parseBoulderCoords(svg) {
  const boulderMatch = svg.match(/id="star-boulder"[^>]*data-ball-x="([\d.]+)"[^>]*data-ball-y="([\d.]+)"[^>]*transform="translate\(([\d.]+),\s*([\d.]+)\)"/);
  assert.ok(boulderMatch, 'SVG should include #star-boulder with data-ball-x, data-ball-y, and translate transform');
  const x = Number(boulderMatch[1]);
  const y = Number(boulderMatch[2]);
  assert.equal(x, Number(boulderMatch[3]), 'data-ball-x should match translate X');
  assert.equal(y, Number(boulderMatch[4]), 'data-ball-y should match translate Y');
  return { x, y };
}

function parseBotCoords(svg) {
  const botMatch = svg.match(/id="star-push-bot"[^>]*data-bot-x="([\d.]+)"[^>]*data-bot-y="([\d.]+)"/);
  assert.ok(botMatch, 'SVG should include #star-push-bot with data-bot-x and data-bot-y');
  return { x: Number(botMatch[1]), y: Number(botMatch[2]) };
}

function parseProgressBarWidth(svg) {
  const barMatch = svg.match(/id="star-progress-fill"[^>]*width="([\d.]+)"/);
  assert.ok(barMatch, 'SVG should include #star-progress-fill with numeric width');
  return Number(barMatch[1]);
}

test('star-climb-live-svg: --stars 3586/4500/5000/5200 几何与文案实时联动', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-star-climb-'));
  try {
    const dir3586 = path.join(tmpRoot, 's3586');
    const dir4500 = path.join(tmpRoot, 's4500');
    const dir5000 = path.join(tmpRoot, 's5000');
    const dir5200 = path.join(tmpRoot, 's5200');

    const res3586 = runGeneratorWithStars(3586, dir3586);
    const res4500 = runGeneratorWithStars(4500, dir4500);
    const res5000 = runGeneratorWithStars(5000, dir5000);
    const res5200 = runGeneratorWithStars(5200, dir5200);

    for (const [label, svg] of [['dark', res3586.darkSvg], ['light', res3586.lightSvg]]) {
      assert.match(svg, /width="960"\s+height="300"\s+viewBox="0 0 960 300"/, `${label} SVG should use 960x300 viewBox`);
      assert.ok(svg.includes('3,586'), `${label} SVG should contain 3,586`);
      assert.ok(svg.includes('1,414'), `${label} SVG should contain remaining 1,414`);
      assert.ok(svg.includes('71.7%'), `${label} SVG should contain 71.7%`);
      assert.ok(svg.includes('3,586 ★ NOW'), `${label} SVG should contain 3,586 ★ NOW marker`);
      assert.ok(svg.includes('Current Stars:'), `${label} SVG should display Current Stars readout`);
      assert.ok(svg.includes('LIVE · AUTO-SYNCED WITH GITHUB STARS'), `${label} SVG should display live sync indicator`);
      assert.ok(svg.includes('<animate'), `${label} SVG should contain pure SVG animate elements`);
      assert.ok(!svg.includes('3,200+'), `${label} SVG must not contain hardcoded 3,200+`);
    }
    assert.equal(res3586.meta.stars, 3586);
    assert.equal(res3586.meta.remaining, 1414);
    assert.equal(res3586.meta.pctText, '71.7%');
    assert.equal(res3586.meta.summitReached, false);

    assert.ok(res4500.darkSvg.includes('4,500'));
    assert.ok(res4500.darkSvg.includes('500 ★ left'));
    assert.ok(res4500.darkSvg.includes('90.0%'));
    assert.ok(!res4500.darkSvg.includes('3,200+'));

    const ball3586 = parseBoulderCoords(res3586.darkSvg);
    const ball4500 = parseBoulderCoords(res4500.darkSvg);
    const ball5000 = parseBoulderCoords(res5000.darkSvg);

    assert.ok(ball4500.x > ball3586.x, `Expected 4500 ballX (${ball4500.x}) > 3586 ballX (${ball3586.x})`);
    assert.ok(ball4500.y < ball3586.y, `Expected 4500 ballY (${ball4500.y}) < 3586 ballY (${ball3586.y}) so it sits higher uphill`);
    assert.ok(ball5000.x > ball4500.x, `Expected 5000 ballX (${ball5000.x}) > 4500 ballX (${ball4500.x})`);
    assert.ok(ball5000.y < ball4500.y, `Expected 5000 ballY (${ball5000.y}) < 4500 ballY (${ball4500.y})`);

    const bot3586 = parseBotCoords(res3586.darkSvg);
    const bot4500 = parseBotCoords(res4500.darkSvg);
    assert.ok(bot4500.x > bot3586.x && bot4500.y < bot3586.y, 'Pushing bot should also advance uphill with the boulder');

    const bar3586 = parseProgressBarWidth(res3586.darkSvg);
    const bar4500 = parseProgressBarWidth(res4500.darkSvg);
    const bar5000 = parseProgressBarWidth(res5000.darkSvg);
    assert.ok(bar4500 > bar3586 && bar5000 > bar4500, 'Progress bar fill width should grow monotonically');

    for (const [stars, res] of [[5000, res5000], [5200, res5200]]) {
      const formatted = stars.toLocaleString('en-US');
      assert.ok(res.darkSvg.includes(formatted), `SVG should contain ${formatted}`);
      assert.ok(res.darkSvg.includes('100.0%'), 'Summit SVG should display 100.0%');
      assert.ok(res.darkSvg.includes('Summit Reached!'), 'Summit SVG should display Summit Reached! copy');
      assert.ok(res.darkSvg.includes('10,000'), 'Summit SVG should indicate next 10,000 milestone');
      assert.ok(!res.darkSvg.includes('3,200+'), 'Summit SVG must not contain 3,200+');
      assert.equal(res.meta.summitReached, true);
      assert.equal(res.meta.remaining, 0);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('star-climb-live-svg: GitHub API 失败时从现有 SVG 兜底读取真实 Star 数', async () => {
  const mod = await import(pathToFileURL(SCRIPT_PATH).href);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-star-fallback-'));
  try {
    await mod.generateStarClimbAssets({ stars: 4123, outDir: tmpDir, writeMeta: true });
    const fetched = await mod.fetchLiveStars({
      outDir: tmpDir,
      fetchImpl: async () => {
        throw new Error('simulated network timeout');
      }
    });
    assert.equal(fetched.source, 'fallback');
    assert.equal(fetched.stars, 4123);
    assert.match(fetched.error, /simulated network timeout/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('star-climb-live-svg: 仓库双色 SVG 资产已移除 3,200+ 静态旧值且实时星标自洽', async () => {
  const { extractStarsFromSvg, formatNumber } = await import('../scripts/generate-star-climb-svg.mjs');
  for (const filePath of [DARK_ASSET_PATH, LIGHT_ASSET_PATH]) {
    assert.ok(fs.existsSync(filePath), `Expected SVG asset to exist: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(!content.includes('3,200+'), `${path.basename(filePath)} must not contain 3,200+`);
    assert.ok(!content.includes('elviscjn-cjn'), `${path.basename(filePath)} must not contain legacy ID elviscjn-cjn`);
    const stars = extractStarsFromSvg(content);
    assert.ok(Number.isInteger(stars) && stars >= 3586, `${path.basename(filePath)} should have valid stars >= 3586 (got ${stars})`);
    const expectedPct = `${(Math.round(Math.min(100, (stars / 5000) * 100) * 10) / 10).toFixed(1)}%`;
    const expectedLeft = formatNumber(Math.max(0, 5000 - stars));
    assert.ok(content.includes(formatNumber(stars)), `${path.basename(filePath)} should reflect ${formatNumber(stars)} stars`);
    assert.ok(content.includes(expectedPct), `${path.basename(filePath)} should reflect ${expectedPct} progress`);
    assert.ok(content.includes(expectedLeft), `${path.basename(filePath)} should reflect ${expectedLeft} stars left`);
  }
});

test('star-climb-live-svg: GitHub Actions 工作流结构完整含 schedule/live-assets 且已移除 watch 触发器', () => {
  assert.ok(fs.existsSync(WORKFLOW_PATH), 'Workflow file .github/workflows/sync-star-climb-svg.yml should exist');
  const yml = fs.readFileSync(WORKFLOW_PATH, 'utf8');

  assert.doesNotMatch(yml, /^\s*watch:\s*$/m, 'Workflow should not trigger on public watch events');
  assert.doesNotMatch(yml, /types:\s*\[\s*started\s*\]/, 'Workflow should not listen for watch started type');
  assert.match(yml, /^\s*schedule:\s*$/m, 'Workflow should include schedule trigger');
  assert.match(yml, /cron:\s*['"]\*\/30 \* \* \* \*['"]/, 'Schedule should run every 30 minutes');
  assert.match(yml, /^\s*workflow_dispatch:\s*$/m, 'Workflow should support manual workflow_dispatch');
  assert.match(yml, /^\s*push:\s*$/m, 'Workflow should trigger on main push');
  assert.match(yml, /branches:\s*\[\s*main\s*\]/, 'Push trigger should target main branch');
  assert.match(yml, /^permissions:\r?\n\s+contents:\s*read\b/m, 'Workflow root should declare contents: read permission');
  assert.match(yml, /contents:\s*write/, 'Publish job should declare contents: write permission');
  assert.match(yml, /group:\s*sync-star-climb-svg/, 'Workflow should define concurrency group');
  assert.match(yml, /cancel-in-progress:\s*true/, 'Workflow should cancel in-progress duplicate runs');
  assert.match(yml, /node-version:\s*["']?22["']?/, 'Workflow should set up Node 22');
  assert.match(yml, /node scripts\/generate-star-climb-svg\.mjs --out-dir \/tmp\/live-star-assets/, 'Workflow should invoke generator into /tmp/live-star-assets');
  assert.match(yml, /GITHUB_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/, 'Workflow should pass secrets.GITHUB_TOKEN');
  assert.match(yml, /git checkout --orphan live-assets/, 'Workflow should use orphan live-assets branch');
  assert.match(yml, /git push --force origin HEAD:refs\/heads\/live-assets/, 'Workflow should force-push single commit to live-assets');
  assert.ok(yml.includes('star-climb-5000-dark.svg'), 'Workflow should publish dark SVG');
  assert.ok(yml.includes('star-climb-5000-light.svg'), 'Workflow should publish light SVG');
  assert.ok(yml.includes('star-meta.json'), 'Workflow should publish star-meta.json');
});
