'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { TARGET_MAP, sha256File, writeSha256Manifest } = require('../scripts/build-native');
const packageRelease = require('../scripts/package-release');

test('build-native.yml uses supported macos-15 runner for both Darwin targets and writes SHA-256 after codesign', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-native.yml'), 'utf8');

  assert.equal(/\bmacos-14\b/.test(yml), false, 'build-native.yml must not reference retired macos-14 runner');
  assert.match(yml, /key:\s*darwin-x64[\s\S]*?runner:\s*macos-15[\s\S]*?target:\s*x86_64-apple-darwin/);
  assert.match(yml, /key:\s*darwin-arm64[\s\S]*?runner:\s*macos-15[\s\S]*?target:\s*aarch64-apple-darwin/);

  const buildIdx = yml.indexOf('node scripts/build-native.js --key ${{ matrix.key }} --target ${{ matrix.target }} --skip-sha256');
  const signIdx = yml.indexOf('codesign -s - --force dist/native/${{ matrix.key }}/${{ matrix.exe }}');
  const shaIdx = yml.indexOf('node scripts/build-native.js --write-sha256 dist/native/${{ matrix.key }}/${{ matrix.exe }}');
  const uploadIdx = yml.indexOf('name: Upload native artifact');

  assert.ok(buildIdx !== -1, 'build step must pass --skip-sha256 so pre-signing checksums are not written');
  assert.ok(signIdx > buildIdx, 'codesign step must run after build step');
  assert.ok(shaIdx > signIdx, 'final SHA-256 manifest step must run after codesign');
  assert.ok(uploadIdx > shaIdx, 'upload step must run after final SHA-256 manifest step');

  assert.match(yml, /^permissions:\s*\n\s+contents:\s*read\b/m);
  for (const line of yml.split(/\r?\n/)) {
    const m = line.match(/^\s*uses:\s*([^\s#]+)/);
    if (m && !m[1].startsWith('./')) {
      assert.match(m[1], /^[^@]+@[0-9a-f]{40}$/, `unpinned action in build-native.yml: ${m[1]}`);
    }
  }
});

test('release.yml supports non-publishing dry_run and verifies all 6 downloaded native artifacts', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');

  assert.match(yml, /workflow_dispatch:\s*\n\s+inputs:\s*\n\s+dry_run:/);
  assert.match(yml, /publish-release:[\s\S]*?if:\s*\$\{\{\s*inputs\.dry_run\s*!=\s*true\s*&&\s*github\.ref_type\s*==\s*'tag'\s*\}\}/);
  assert.match(yml, /^permissions:\s*\n\s+contents:\s*read\b/m);

  const checks = yml.match(/diff -u .*checksums\.txt .*\*\.zip \*\.vsix .*\r?\n\s+sha256sum --strict -c checksums\.txt/g);
  assert.equal(checks?.length, 2, 'only files covered by the manifest may be staged and published');
  assert.match(yml, /fail_on_unmatched_files: true/);
  for (const key of Object.keys(TARGET_MAP)) {
    assert.ok(yml.includes(key), `release.yml must explicitly verify native target ${key}`);
  }

  for (const line of yml.split(/\r?\n/)) {
    const m = line.match(/^\s*uses:\s*([^\s#]+)/);
    if (m && !m[1].startsWith('./')) {
      assert.match(m[1], /^[^@]+@[0-9a-f]{40}$/, `unpinned action in release.yml: ${m[1]}`);
    }
  }
});

test('post-signing --write-sha256 manifest verifies signed binaries in a non-publishing package run', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-release-dryrun-'));
  try {
    const distNativeDir = path.join(tmpDir, 'dist-native');
    const distReleaseDir = path.join(tmpDir, 'dist-release');
    const helperPath = path.join(tmpDir, 'cli-window-helper.exe');
    const helperShaPath = `${helperPath}.sha256`;

    fs.writeFileSync(helperPath, Buffer.from('MZ-simulated-ci-windows-helper'));
    const helperSha = sha256File(helperPath);
    fs.writeFileSync(helperShaPath, `${helperSha}  scripts/cli-window-helper.exe\n`, 'utf8');

    const expectedNativeHashes = {};
    for (const [key, spec] of Object.entries(TARGET_MAP)) {
      const dir = path.join(distNativeDir, key);
      fs.mkdirSync(dir, { recursive: true });
      const binPath = path.join(dir, spec.exe);
      fs.writeFileSync(binPath, Buffer.from(`pre-sign-binary-${key}-${spec.triple}`));

      if (key.startsWith('darwin-')) {
        // Record a pre-signing manifest first, then simulate codesign --force mutating the binary.
        writeSha256Manifest(binPath);
        fs.appendFileSync(binPath, Buffer.from('\n__CODESIGN_FORCE_SIGNATURE_BLOB__'));
        assert.throws(
          () => packageRelease.ensureNativeBinaries({ distNativeDir, useCiArtifact: true }),
          /原生产物哈希校验失败/,
          `stale pre-signing .sha256 for ${key} must fail verification`
        );
      }

      // Recompute final manifest after signing via the CLI entrypoint used by build-native.yml.
      const out = execFileSync(
        process.execPath,
        [path.join(ROOT, 'scripts', 'build-native.js'), '--write-sha256', binPath],
        { encoding: 'utf8', windowsHide: true, timeout: 15000 }
      );
      const parsed = JSON.parse(out);
      assert.equal(parsed.sha256, sha256File(binPath));
      expectedNativeHashes[key] = parsed.sha256;

      // Verify manifest matches GNU sha256sum -c format ("<hex>  <filename>\n").
      const manifestText = fs.readFileSync(`${binPath}.sha256`, 'utf8');
      assert.equal(manifestText, `${parsed.sha256}  ${spec.exe}\n`);
    }

    // Run a non-publishing package run into the isolated temp directory.
    const results = packageRelease.main({
      distDir: distReleaseDir,
      distNativeDir,
      ciHelperPath: helperPath,
      ciSha256File: helperShaPath,
      useCiArtifact: true,
      skipBuild: true,
      skipCleanCheck: true
    });

    assert.ok(results.length >= 9, `expected all platform zips + bundles + vsix, got ${results.length}`);
    for (const key of Object.keys(TARGET_MAP)) {
      assert.equal(results.nativeBinaries[key]?.sha256, expectedNativeHashes[key], `verified native hash mismatch for ${key}`);
    }

    const checksumsPath = path.join(distReleaseDir, 'checksums.txt');
    assert.ok(fs.existsSync(checksumsPath), 'checksums.txt must be generated');
    const lines = fs.readFileSync(checksumsPath, 'utf8').trim().split(/\r?\n/);
    assert.equal(lines.length, results.length);
    for (const line of lines) {
      const m = line.match(/^([a-f0-9]{64})  (.+)$/);
      assert.ok(m, `invalid checksums.txt line: ${line}`);
      const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(distReleaseDir, m[2]))).digest('hex');
      assert.equal(actual, m[1], `checksum mismatch for ${m[2]}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
