'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { generateDevFixtures, removeDevFixtures } = require('../scripts/generate-dev-fixtures');
let readLocalMediaSlice = null;
try { ({ readLocalMediaSlice } = require('../lib/meter-media-preview')); } catch { }
let probeLocalHtmlRisk = null;
try { ({ probeLocalHtmlRisk } = require('../lib/meter-file-reveal')); } catch { }

test('Wave 7 (#11): generate-dev-fixtures creates valid HTML/media/native corpus in temp dir with zero repo pollution', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dev-fixtures-'));
  try {
    const res = generateDevFixtures({ outDir: tmpDir, clean: true });
    assert.equal(res.ok, true);
    assert.ok(res.count >= 18, `expected >= 18 fixture files, got ${res.count}`);

    // 1. Large SPA HTML (> 1 MiB) & minified single-line HTML structural properties (+ risk probe when present)
    const largeHtmlPath = path.join(tmpDir, 'html', 'large-spa-1mb.html');
    assert.ok(fs.statSync(largeHtmlPath).size > 1024 * 1024, 'large SPA fixture must exceed 1 MiB');
    const largeHead = fs.readFileSync(largeHtmlPath, 'utf8').slice(0, 4096);
    assert.ok(largeHead.includes('<script'), 'large SPA fixture must contain script tag');
    if (typeof probeLocalHtmlRisk === 'function') {
      assert.equal(probeLocalHtmlRisk(largeHtmlPath).risky, true);
    }

    const minHtmlPath = path.join(tmpDir, 'html', 'minified-single-line.html');
    const minLines = fs.readFileSync(minHtmlPath, 'utf8').split(/\r?\n/);
    assert.ok(Math.max(...minLines.map(l => l.length)) >= 10000, 'minified HTML must contain an ultra-long line');
    if (typeof probeLocalHtmlRisk === 'function') {
      assert.equal(probeLocalHtmlRisk(minHtmlPath).risky, true);
    }

    // 2. Valid PNG, GIF89a, SVG, corrupt PNG & unsupported PSD magic bytes (+ media slice probe when present)
    const pngPath = path.join(tmpDir, 'media', '01_landscape.png');
    assert.deepEqual([...fs.readFileSync(pngPath).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const gifPath = path.join(tmpDir, 'media', '05_anim.gif');
    assert.equal(fs.readFileSync(gifPath).subarray(0, 6).toString('ascii'), 'GIF89a');
    const corruptPath = path.join(tmpDir, 'media', 'corrupt_bad_magic.png');
    assert.notDeepEqual([...fs.readFileSync(corruptPath).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const psdPath = path.join(tmpDir, 'media', 'unsupported_raw.psd');
    assert.equal(fs.readFileSync(psdPath).subarray(0, 4).toString('ascii'), '8BPS');
    if (typeof readLocalMediaSlice === 'function') {
      const pngRes = await readLocalMediaSlice(pngPath);
      assert.equal(pngRes.ok, true);
      assert.equal(pngRes.kind, 'image');
      assert.equal(pngRes.mime, 'image/png');
      const gifRes = await readLocalMediaSlice(gifPath);
      assert.equal(gifRes.ok, true);
      assert.equal(gifRes.mime, 'image/gif');
      const corruptRes = await readLocalMediaSlice(corruptPath);
      assert.equal(corruptRes.reason, 'corrupt_or_mismatch');
      const psdRes = await readLocalMediaSlice(psdPath);
      assert.equal(psdRes.kind, 'metadata');
    }

    // 3. Native passthrough files (.md / .pdf / .bin) & GALLERY_VERIFICATION.md exist and are non-empty
    const pdfBuf = fs.readFileSync(path.join(tmpDir, 'native', 'sample_annotated.pdf'));
    assert.ok(pdfBuf.subarray(0, 5).toString('ascii') === '%PDF-');
    const checklist = fs.readFileSync(path.join(tmpDir, 'GALLERY_VERIFICATION.md'), 'utf8');
    assert.ok(checklist.includes('file:///'));
    assert.ok(checklist.includes('large-spa-1mb.html'));
    assert.ok(checklist.includes('corrupt_bad_magic.png'));
    assert.ok(checklist.includes('4-item full-width 2-col portrait masonry'));
    assert.ok(checklist.includes('5-item full-width 3-col portrait masonry'));
    assert.ok(checklist.includes('Long gallery scroll anti-collapse stress'));
    assert.ok(checklist.includes('```mermaid'));

    // 4. Verify .gitignore keeps default output directory out of git and releases
    const gitignore = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
    assert.match(gitignore, /^test-fixtures\/$/m);

    // 5. Verify removeDevFixtures cleanly deletes the corpus without regenerating it
    const rmRes = removeDevFixtures(tmpDir);
    assert.equal(rmRes.ok, true);
    assert.equal(rmRes.removed, true);
    assert.equal(fs.existsSync(tmpDir), false);

    // 6. Safety guard: refuse destructive remove/clean on filesystem root, repo root/core subdirs, home, tmpdir, or symlink
    assert.throws(() => removeDevFixtures(path.parse(tmpDir).root), /protected path/);
    assert.throws(() => removeDevFixtures(path.resolve(__dirname, '..')), /protected path/);
    assert.throws(() => removeDevFixtures(path.resolve(__dirname, '..', 'lib')), /protected path/);
    assert.throws(() => removeDevFixtures(path.resolve(__dirname, '..', 'src')), /protected path/);
    assert.throws(() => removeDevFixtures(os.homedir()), /protected path/);
    assert.throws(() => removeDevFixtures(os.tmpdir()), /protected path/);
    // Non-clean generateDevFixtures must ALSO refuse writing into protected repo subtrees or ancestor junctions pointing into them
    assert.throws(() => generateDevFixtures({ outDir: path.resolve(__dirname, '..', 'src'), clean: false }), /protected path/);
    assert.throws(() => generateDevFixtures({ outDir: path.resolve(__dirname, '..', 'lib', 'nested'), clean: false }), /protected path/);
    const symTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dev-sym-target-'));
    const symLink = path.join(os.tmpdir(), `ag-dev-sym-link-${Date.now()}`);
    const protLink = path.join(os.tmpdir(), `ag-dev-prot-link-${Date.now()}`);
    try {
      fs.symlinkSync(symTarget, symLink, process.platform === 'win32' ? 'junction' : 'dir');
      assert.throws(() => removeDevFixtures(symLink), /symlink|junction/);
      fs.symlinkSync(path.resolve(__dirname, '..', 'src'), protLink, process.platform === 'win32' ? 'junction' : 'dir');
      assert.throws(() => generateDevFixtures({ outDir: path.join(protLink, 'nested-out'), clean: false }), /protected path/);
    } finally {
      try { fs.unlinkSync(symLink); } catch { }
      try { fs.unlinkSync(protLink); } catch { }
      fs.rmSync(symTarget, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
