'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const ALLOWED_LEGACY_ALIAS_REL_PATHS = new Set([
  'lib/meter-collector.js',
  'lib/meter-community-submit.js',
  'lib/meter-core.js',
  'lib/meter-star-badge.js',
  'src/renderer/community-lounge.js',
  'src/renderer/quick-issue-pr-portal.js',
  'scripts/check-clean-whitelist.json',
  'scripts/generate-contributors-timeline.mjs',
  'docs/RELEASE_NOTES.md',
  'tests/meter-brand-and-plugin-migration.test.js',
  'tests/meter-canonical-repo-elvisc06-gate.test.js',
  'tests/meter-github-http.test.js',
  'tests/meter-issue509-repo-rename-and-update.test.js',
  'tests/meter-security-update.test.js',
  'tests/meter-star-climb-live-svg.test.js',
  'tests/rsi-w10-pro4-xiao11wa-updater-launcher-manifest.test.js',
  'tests/rsi-w19-pro2-community-star-security.test.js',
  'tests/rsi-w26-pro4-star-seal-repo-url-alignment.test.js'
]);

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.t3', '.tmp-test', '.tmp-work']);

function collectRepoTextFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectRepoTextFiles(full, out);
    } else if (/\.(?:js|mjs|cjs|ts|json|md|svg|html|css|yml|yaml|sh|ps1)$/i.test(entry.name)) {
      const rel = path.relative(ROOT, full).replace(/\\/g, '/');
      if (rel === 'lib/meter-renderer.js') continue;
      out.push({ full, rel });
    }
  }
  return out;
}

test('Canonical GitHub ID gate: primary manifests, runtime defaults, and docs strictly use elvisc06', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const pluginJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  const vscodePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'ide', 'vscode', 'package.json'), 'utf8'));
  const collector = require(path.join(ROOT, 'lib', 'meter-collector.js'));
  const communitySubmit = require(path.join(ROOT, 'lib', 'meter-community-submit.js'));
  const starBadge = require(path.join(ROOT, 'lib', 'meter-star-badge.js'));
  const modulesConfigSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modules-config.js'), 'utf8');

  assert.equal(pkg.repository?.url, 'https://github.com/elvisc06/antigravity-context-viewer.git');
  assert.equal(pkg.homepage, 'https://github.com/elvisc06/antigravity-context-viewer#readme');
  assert.equal(pkg.bugs?.url, 'https://github.com/elvisc06/antigravity-context-viewer/issues');
  assert.equal(pluginJson.homepage, 'https://github.com/elvisc06/antigravity-context-viewer');
  assert.equal(pluginJson.repository, 'https://github.com/elvisc06/antigravity-context-viewer');
  assert.equal(vscodePkg.publisher, 'elvisc06');
  assert.equal(vscodePkg.repository?.url, 'https://github.com/elvisc06/antigravity-context-viewer.git');

  assert.equal(collector.OFFICIAL_REPO, 'elvisc06/antigravity-context-viewer');
  assert.equal(communitySubmit.COMMUNITY_REPO_OWNER, 'elvisc06');
  assert.equal(communitySubmit.COMMUNITY_REPO_FULL, 'elvisc06/antigravity-context-viewer');
  assert.equal(starBadge.STAR_BADGE_REPO_OWNER, 'elvisc06');
  assert.equal(starBadge.STAR_BADGE_REPO_FULL, 'elvisc06/antigravity-context-viewer');

  assert.ok(
    modulesConfigSrc.includes(`const FALLBACK_PROJECT_VERSION = '${pkg.version}';`),
    `FALLBACK_PROJECT_VERSION in lib/modules-config.js must match package.json (${pkg.version})`
  );
  assert.ok(
    modulesConfigSrc.includes(`const FALLBACK_DISPLAY_VERSION = '${pkg.version}';`),
    `FALLBACK_DISPLAY_VERSION in lib/modules-config.js must match package.json (${pkg.version})`
  );

  for (const relDoc of ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'THIRD_PARTY_NOTICES.md', 'docs/CONTRIBUTORS.md']) {
    const content = fs.readFileSync(path.join(ROOT, relDoc), 'utf8');
    assert.equal(content.includes('elviscjn-cjn'), false, `${relDoc} must not reference legacy ID elviscjn-cjn`);
  }

  const readmeDir = path.join(ROOT, 'docs', 'readme');
  for (const name of fs.readdirSync(readmeDir).filter((f) => f.endsWith('.md'))) {
    const content = fs.readFileSync(path.join(readmeDir, name), 'utf8');
    assert.equal(content.includes('elviscjn-cjn'), false, `docs/readme/${name} must not reference legacy ID elviscjn-cjn`);
  }

  const unexpectedHits = [];
  for (const file of collectRepoTextFiles(ROOT)) {
    const text = fs.readFileSync(file.full, 'utf8');
    if (!text.includes('elviscjn-cjn')) continue;
    if (!ALLOWED_LEGACY_ALIAS_REL_PATHS.has(file.rel)) {
      unexpectedHits.push(file.rel);
    }
  }
  assert.deepEqual(
    unexpectedHits,
    [],
    `Unexpected legacy GitHub ID elviscjn-cjn outside inbound compatibility allowlist: ${unexpectedHits.join(', ')}`
  );
});
