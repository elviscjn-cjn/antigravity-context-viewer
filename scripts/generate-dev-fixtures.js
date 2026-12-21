#!/usr/bin/env node
'use strict';
/**
 * Zero-footprint developer verification corpus generator (#11).
 *
 * Outputs realistic local test fixtures to `.gitignore`-ignored `test-fixtures/dev-corpus/`
 * (or a caller-supplied `--out <dir>`). Zero bytes are bundled into the renderer or release ASAR.
 *
 * Usage:
 *   node scripts/generate-dev-fixtures.js [--out <dir>] [--clean] [--remove]
 *   --clean  : wipe output directory before regenerating fresh fixtures
 *   --remove : delete output directory completely without regenerating (alias: --purge)
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.resolve(REPO_ROOT, 'test-fixtures', 'dev-corpus');

function realpathBestEffort(p) {
  if (!p) return '';
  try {
    let out = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(p) : fs.realpathSync(p);
    if (process.platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(out)) out = out.slice(4);
    return out;
  } catch {
    return '';
  }
}

function resolveTargetWithAncestors(target) {
  const realDirect = realpathBestEffort(target);
  if (realDirect) return realDirect;
  const tail = [];
  let cur = target;
  for (let i = 0; i < 64; i++) {
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
    const realAnc = realpathBestEffort(cur);
    if (realAnc) return path.join(realAnc, ...tail);
  }
  return target;
}

function assertSafeOutDir(targetDir) {
  const target = path.resolve(String(targetDir || ''));
  const toNorm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const sep = process.platform === 'win32' ? '\\' : '/';
  const targetResolved = resolveTargetWithAncestors(target);
  const candidateNorms = Array.from(new Set([toNorm(target), toNorm(targetResolved)]));
  const expandWithReal = (list) => {
    const out = new Set();
    for (const p of list.filter(Boolean)) {
      out.add(toNorm(p));
      const rp = realpathBestEffort(p);
      if (rp) out.add(toNorm(rp));
    }
    return Array.from(out);
  };
  const blockedExact = expandWithReal([
    path.parse(target).root,
    path.parse(targetResolved).root,
    REPO_ROOT,
    os.homedir(),
    os.tmpdir()
  ]);
  const blockedSubtrees = expandWithReal([
    path.join(REPO_ROOT, '.git'),
    path.join(REPO_ROOT, 'lib'),
    path.join(REPO_ROOT, 'src'),
    path.join(REPO_ROOT, 'scripts'),
    path.join(REPO_ROOT, 'tests'),
    ...(process.platform === 'win32'
      ? [process.env.SystemRoot, process.env.WINDIR, 'C:\\Windows', process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData]
      : ['/etc', '/usr', '/bin', '/sbin', '/System', '/Library'])
  ]);
  const inBlockedSubtree = candidateNorms.some(norm =>
    blockedSubtrees.some(b => norm === b || norm.startsWith(b.endsWith(sep) ? b : b + sep))
  );
  const isBlockedExact = candidateNorms.some(norm => blockedExact.includes(norm));
  if (!target || path.dirname(target) === target || isBlockedExact || inBlockedSubtree) {
    throw new Error(`Refusing destructive fixture operation on protected path: ${target}`);
  }
  try {
    const st = fs.lstatSync(target);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing destructive fixture operation on symlink/junction: ${target}`);
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
  return target;
}

// Precomputed IEEE CRC32 table for valid PNG chunks (zero external deps)
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

function makeSolidGradientPng(width, height, rgbA, rgbB) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter none
    const ty = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x++) {
      const tx = width > 1 ? x / (width - 1) : 0;
      const t = (tx * 0.65 + ty * 0.35);
      const border = x < 4 || y < 4 || x >= width - 4 || y >= height - 4;
      const off = rowOff + 1 + x * 3;
      if (border) {
        raw[off] = 240; raw[off + 1] = 244; raw[off + 2] = 248;
      } else {
        raw[off] = Math.round(rgbA[0] + (rgbB[0] - rgbA[0]) * t);
        raw[off + 1] = Math.round(rgbA[1] + (rgbB[1] - rgbA[1]) * t);
        raw[off + 2] = Math.round(rgbA[2] + (rgbB[2] - rgbA[2]) * t);
      }
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function makeAnimatedGif2Frame() {
  // Valid 2-frame 4x4 GIF89a with NETSCAPE2.0 looping extension
  return Buffer.from(
    '47494638396104000400910000' // Header + LSD 4x4, GCT 4 colors
    + '1d4ed810b981f59e0bffffff' // Palette: blue, emerald, amber, white
    + '21ff0b4e45545343415045322e300301000000' // NETSCAPE2.0 loop forever
    + '21f904041e000000' // GCE frame 1 (300ms)
    + '2c0000000004000400000205848fa9cbd000' // Image 1
    + '21f904041e000000' // GCE frame 2 (300ms)
    + '2c00000000040004000002058c8fa9cbd000' // Image 2
    + '3b',
    'hex'
  );
}

function makeMinimalWebmHeader() {
  // Valid EBML + DocType="webm" container header for magic-byte & unsupported/metadata testing
  return Buffer.from(
    '1a45dfa39f4286810142f7810142f2810442f381084282847765626d4287810242858102',
    'hex'
  );
}

function makeSvgFixture(width, height, bg, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${bg}" rx="12"/>
  <rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="3" rx="8"/>
  <text x="${width / 2}" y="${height / 2}" text-anchor="middle" dominant-baseline="central" fill="#ffffff" font-family="system-ui,sans-serif" font-size="${Math.max(18, Math.round(Math.min(width, height) * 0.14))}" font-weight="700">${label} (${width}×${height})</text>
</svg>\n`;
}

function makeLargeSpaHtml(targetBytes = 1180000) {
  const head = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Dev Fixture · Large Single-File SPA (&gt;1 MiB)</title>
<style>
  :root{color-scheme:light dark;--bg:#f8fafc;--fg:#0f172a;--card:#fff;--border:#cbd5e1;--accent:#2563eb}
  @media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#f1f5f9;--card:#1e293b;--border:#334155;--accent:#60a5fa}}
  body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font:14px/1.6 system-ui,sans-serif}
  .card{max-width:780px;margin:0 auto;padding:20px;border-radius:14px;background:var(--card);border:1px solid var(--border)}
</style>
</head>
<body>
<div id="root"></div>
<script>
const CHUNKS = [
`;
  const tail = `];
document.getElementById('root').innerHTML =
  '<main class="card"><h1>Large SPA Streaming Preview Verified</h1>' +
  '<p>Embedded payload chunks: <strong>' + CHUNKS.length + '</strong> (streaming loopback isolated origin OK).</p></main>';
</script>
</body>
</html>
`;
  const line = JSON.stringify('chunk-data-' + 'x'.repeat(240)) + ',\n';
  const needed = Math.max(10, Math.ceil((targetBytes - head.length - tail.length) / line.length));
  return head + line.repeat(needed) + tail;
}

function makeMinifiedSingleLineHtml(lineLength = 42000) {
  const pad = '<span>min-token</span>'.repeat(Math.ceil(lineLength / 22));
  return `<!doctype html><html><head><meta charset="utf-8"><title>Minified Single-Line HTML</title></head><body><main>${pad}</main></body></html>`;
}

function makeNormalShowcaseHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>Dev Fixture · Normal Adaptive Showcase</title>
<style>
  :root{--bg:#f8fafc;--fg:#0f172a;--card:#ffffff;--border:#cbd5e1;--accent:#2563eb}
  @media(prefers-color-scheme:dark){:root{--bg:#0f172a;--fg:#e2e8f0;--card:#1e293b;--border:#334155;--accent:#60a5fa}}
  body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font:14px/1.6 system-ui,sans-serif}
  .card{max-width:720px;margin:0 auto;padding:20px;border-radius:12px;background:var(--card);border:1px solid var(--border)}
</style>
</head>
<body>
  <main class="card">
    <h1>Normal Adaptive HTML Showcase</h1>
    <p>Used to verify side-panel preview, conversation isolation, and clean tab closing.</p>
  </main>
</body>
</html>\n`;
}

function makeMinimalPdf() {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    '4 0 obj\n<< /Length 62 >>\nstream\nBT /F1 14 Tf 28 110 Td (Antigravity Dev Fixture PDF Passthrough) Tj ET\nendstream\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += obj;
  }
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

function generateDevFixtures(options = {}) {
  const outDir = assertSafeOutDir(options.outDir || DEFAULT_OUT_DIR);
  if (options.clean) {
    let existsOrLink = false;
    try { fs.lstatSync(outDir); existsOrLink = true; } catch { }
    if (existsOrLink) {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }
  const htmlDir = path.join(outDir, 'html');
  const mediaDir = path.join(outDir, 'media');
  const nativeDir = path.join(outDir, 'native');
  fs.mkdirSync(htmlDir, { recursive: true });
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(nativeDir, { recursive: true });

  const written = [];
  const put = (absPath, data) => {
    fs.writeFileSync(absPath, data);
    written.push({
      path: absPath,
      relPath: path.relative(outDir, absPath).replace(/\\/g, '/'),
      bytes: Buffer.isBuffer(data) ? data.byteLength : Buffer.byteLength(String(data), 'utf8')
    });
  };

  // 1. HTML fixtures (#3, #4, #5)
  put(path.join(htmlDir, 'normal-showcase.html'), makeNormalShowcaseHtml());
  put(path.join(htmlDir, 'large-spa-1mb.html'), makeLargeSpaHtml(1180000));
  put(path.join(htmlDir, 'minified-single-line.html'), makeMinifiedSingleLineHtml(42000));

  // 2. Valid + corrupt + unsupported media fixtures (#6, #9, #10)
  put(path.join(mediaDir, '01_landscape.png'), makeSolidGradientPng(640, 400, [29, 78, 216], [14, 165, 233]));
  put(path.join(mediaDir, '02_chart.png'), makeSolidGradientPng(640, 400, [16, 185, 129], [5, 150, 105]));
  put(path.join(mediaDir, '03_square.png'), makeSolidGradientPng(480, 480, [124, 58, 237], [219, 39, 119]));
  put(path.join(mediaDir, '04_wide_pano.svg'), makeSvgFixture(1440, 360, '#1d4ed8', 'WIDE PANORAMA'));
  put(path.join(mediaDir, '05_anim.gif'), makeAnimatedGif2Frame());
  put(path.join(mediaDir, '06_clip.webm'), makeMinimalWebmHeader());
  put(path.join(mediaDir, '07_portrait_a.png'), makeSolidGradientPng(300, 460, [15, 118, 110], [20, 184, 166]));
  put(path.join(mediaDir, '08_portrait_b.png'), makeSolidGradientPng(300, 520, [180, 83, 9], [245, 158, 11]));
  put(path.join(mediaDir, '09_portrait_c.png'), makeSolidGradientPng(300, 420, [67, 56, 202], [99, 102, 241]));
  put(path.join(mediaDir, '10_portrait_d.png'), makeSolidGradientPng(300, 490, [190, 24, 93], [244, 63, 94]));
  put(path.join(mediaDir, '11_portrait_e.png'), makeSolidGradientPng(300, 450, [30, 64, 175], [59, 130, 246]));
  // Additional portrait + landscape cards for long-gallery zero-CLS scroll stress verification
  put(path.join(mediaDir, '12_scroll_a.png'), makeSolidGradientPng(480, 320, [14, 116, 144], [56, 189, 248]));
  put(path.join(mediaDir, '13_scroll_b.png'), makeSolidGradientPng(480, 320, [109, 40, 217], [167, 139, 250]));
  put(path.join(mediaDir, '14_scroll_c.png'), makeSolidGradientPng(480, 320, [21, 128, 61], [74, 222, 128]));
  put(path.join(mediaDir, '15_scroll_d.png'), makeSolidGradientPng(480, 320, [194, 65, 12], [251, 146, 60]));
  put(path.join(mediaDir, 'corrupt_bad_magic.png'), Buffer.from('NOT A REAL PNG HEADER — CORRUPT FIXTURE\n', 'utf8'));
  put(path.join(mediaDir, 'unsupported_raw.psd'), Buffer.from('8BPS\x00\x01\x00\x00\x00\x00\x00\x00\x00\x03', 'binary'));

  // 3. Native passthrough fixtures (.md / .pdf / .bin)
  put(path.join(nativeDir, 'sample_doc.md'), [
    '# Native Dual-Mode Markdown Sample',
    '',
    'Double-clicking this file in the Workspace file tree must pass through to Antigravity native preview.',
    '',
    '| Case | Expected |',
    '| :--- | :--- |',
    '| `.md` | Native dual-mode viewer |',
    '| `.pdf` | Native annotated PDF viewer |',
    ''
  ].join('\n'));
  put(path.join(nativeDir, 'sample_annotated.pdf'), makeMinimalPdf());
  put(path.join(nativeDir, 'sample_binary.bin'), Buffer.from([0x00, 0x01, 0x02, 0x7f, 0x80, 0xff, 0xde, 0xad, 0xbe, 0xef]));

  // 4. Full 1–11 gallery & feature verification checklist with clickable file:/// URIs
  const u = (sub) => pathToFileURL(path.join(outDir, sub)).href;
  const checklist = [
    '# Developer Verification Corpus (Items 1–11)',
    '',
    '> Generated by `node scripts/generate-dev-fixtures.js`. Directory is gitignored (`test-fixtures/`) and adds 0 bytes to releases.',
    '',
    '## 1. HTML Streaming & Freeze-Guard Fixtures (#3, #4, #5)',
    `- [normal-showcase.html](${u('html/normal-showcase.html')}) — Normal side-panel preview & tab close`,
    `- [large-spa-1mb.html](${u('html/large-spa-1mb.html')}) — >1 MiB SPA shell (static banner -> isolated loopback script render)`,
    `- [minified-single-line.html](${u('html/minified-single-line.html')}) — >40 KB single-line HTML freeze guard`,
    '',
    '## 2. Native Passthrough Fixtures (#6)',
    `- [sample_doc.md](${u('native/sample_doc.md')}) — Must open in native dual-mode Markdown preview`,
    `- [sample_annotated.pdf](${u('native/sample_annotated.pdf')}) — Must open in native annotated PDF preview`,
    `- [sample_binary.bin](${u('native/sample_binary.bin')}) — Non-media binary file`,
    '',
    '## 3. Inline Gallery Matrix & Lightbox Fixtures (#6, #9, #10)',
    `- Single: [01_landscape.png](${u('media/01_landscape.png')})`,
    `- Pair with wide panorama (must stack 1+1): [04_wide_pano.svg](${u('media/04_wide_pano.svg')}) [01_landscape.png](${u('media/01_landscape.png')})`,
    `- 8-item tiered mixed (1–4 / 05 GIF + 06 WEBM / 07+08): [01](${u('media/01_landscape.png')}) [02](${u('media/02_chart.png')}) [03](${u('media/03_square.png')}) [04](${u('media/07_portrait_a.png')}) [05.gif](${u('media/05_anim.gif')}) [06.webm](${u('media/06_clip.webm')}) [07](${u('media/08_portrait_b.png')}) [08](${u('media/09_portrait_c.png')})`,
    `- 4-item full-width 2-col portrait masonry (2+2, 100% panel width): [p1](${u('media/07_portrait_a.png')}) [p2](${u('media/08_portrait_b.png')}) [p3](${u('media/09_portrait_c.png')}) [p4](${u('media/10_portrait_d.png')})`,
    `- 5-item full-width 3-col portrait masonry (zero trailing gap): [p1](${u('media/07_portrait_a.png')}) [p2](${u('media/08_portrait_b.png')}) [p3](${u('media/09_portrait_c.png')}) [p4](${u('media/10_portrait_d.png')}) [p5](${u('media/11_portrait_e.png')})`,
    `- Long gallery scroll anti-collapse stress (13 items): [01](${u('media/01_landscape.png')}) [02](${u('media/02_chart.png')}) [03](${u('media/03_square.png')}) [04](${u('media/07_portrait_a.png')}) [05](${u('media/08_portrait_b.png')}) [06](${u('media/09_portrait_c.png')}) [07](${u('media/10_portrait_d.png')}) [08](${u('media/11_portrait_e.png')}) [09](${u('media/12_scroll_a.png')}) [10](${u('media/13_scroll_b.png')}) [11](${u('media/14_scroll_c.png')}) [12](${u('media/15_scroll_d.png')}) [13](${u('media/04_wide_pano.svg')})`,
    `- Diagnostic errors (corrupt magic & unsupported format): [corrupt_bad_magic.png](${u('media/corrupt_bad_magic.png')}) [unsupported_raw.psd](${u('media/unsupported_raw.psd')})`,
    '',
    '## 4. Narrow Mermaid Horizontal Centering Verification',
    '```mermaid',
    'flowchart TD',
    '  A[User Prompt] --> B[Context Meter]',
    '  B --> C[Zero-CLS Gallery]',
    '```',
    ''
  ].join('\n');
  put(path.join(outDir, 'GALLERY_VERIFICATION.md'), checklist);

  return { ok: true, outDir, count: written.length, files: written };
}

function removeDevFixtures(outDir = DEFAULT_OUT_DIR) {
  const target = assertSafeOutDir(outDir || DEFAULT_OUT_DIR);
  const existed = fs.existsSync(target);
  if (existed) {
    fs.rmSync(target, { recursive: true, force: true });
  }
  return { ok: true, outDir: target, removed: existed };
}

function parseCliArgs(argv) {
  const opts = { outDir: DEFAULT_OUT_DIR, clean: false, remove: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--clean') opts.clean = true;
    else if (argv[i] === '--remove' || argv[i] === '--purge') opts.remove = true;
    else if (argv[i] === '--out' && argv[i + 1]) opts.outDir = argv[++i];
  }
  return opts;
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.remove) {
    const res = removeDevFixtures(opts.outDir);
    console.log(res.removed
      ? `Removed developer verification fixtures at ${res.outDir}`
      : `No developer verification fixtures found at ${res.outDir}`);
  } else {
    const res = generateDevFixtures(opts);
    const totalBytes = res.files.reduce((sum, f) => sum + f.bytes, 0);
    console.log(`Generated ${res.count} developer verification fixtures (${totalBytes} bytes) in ${res.outDir}`);
  }
}

module.exports = {
  DEFAULT_OUT_DIR,
  generateDevFixtures,
  removeDevFixtures,
  makeSolidGradientPng,
  makeAnimatedGif2Frame,
  makeLargeSpaHtml,
  makeMinifiedSingleLineHtml,
  makeMinimalPdf
};
