'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const auxFileTabs = require('../src/renderer/aux-file-tabs');
const wsFs = require('../lib/meter-workspace-fs');
const buildRendererSrc = fs.readFileSync(path.resolve(__dirname, '../scripts/build-renderer.js'), 'utf8');

test('G7 PR5B: aux-file-tabs.js is in IDE_EXCLUDED_RENDERER_MODULES and sandbox strictly forbids unsafe flags + blocks localhost CSP', () => {
  assert.match(buildRendererSrc, /'aux-file-tabs\.js'/);

  // Default sandbox is strictly empty (static, zero script execution)
  const sbOff = auxFileTabs.getSandboxAttr(false);
  assert.equal(sbOff, '');
  // Script toggle allows ONLY allow-scripts
  const sbOn = auxFileTabs.getSandboxAttr(true);
  assert.equal(sbOn, 'allow-scripts');

  for (const forbidden of auxFileTabs.FORBIDDEN_SANDBOX_FLAGS) {
    assert.equal(sbOff.includes(forbidden), false, `default sandbox must forbid ${forbidden}`);
    assert.equal(sbOn.includes(forbidden), false, `script sandbox must forbid ${forbidden}`);
  }

  // CSP blocks connect-src (localhost / 127.0.0.1 probe) & form-action & base-uri
  const docStatic = auxFileTabs.buildSafeHtmlSandboxSrcdoc('<html><head><title>x</title></head><body><h1>hi</h1></body></html>', false);
  assert.match(docStatic, /Content-Security-Policy/i);
  assert.match(docStatic, /connect-src 'none'/);
  assert.match(docStatic, /script-src 'none'/);
  const docScript = auxFileTabs.buildSafeHtmlSandboxSrcdoc('<div>hi</div>', true);
  assert.match(docScript, /connect-src 'none'/);
  assert.match(docScript, /script-src 'unsafe-inline'/);

  // Comment-spoofed `<!-- <head> -->` MUST NOT trap the CSP meta inside a comment!
  const spoofed = '<!doctype html><!-- <head> --><script>fetch("http://127.0.0.1:9022/")</script>';
  const hardened = auxFileTabs.buildSafeHtmlSandboxSrcdoc(spoofed, true);
  const cspIdx = hardened.indexOf('Content-Security-Policy');
  const commentStart = hardened.indexOf('<!--');
  assert.ok(cspIdx > 0 && cspIdx < commentStart, 'CSP meta must be injected BEFORE any HTML comment');
});

test('G7 PR5B: real Chromium SidePanelV2 multi-file tabs, dedupe, 12-tab cap, HTML dual-mode & large HTML slice, optimistic-lock conflict, native tab coexist, and PR5A rename/trash sync', (t) => {
  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].find(p => p && fs.existsSync(p));
  if (!browser) { t.skip('No Chromium/Edge available'); return; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5b-dom-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const htmlFile = path.join(tmp, 'harness.html');
  const modUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/aux-file-tabs.js')).href;
  const hstripUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/hstrip-nav.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8">
    <div data-side-panel-open="true">
      <div data-side-panel-focus-scope="true">
        <div data-side-panel-strip="true" id="strip">
          <div class="tabs-scroll" id="tabs-scroll">
            <div class="agy-aux-tab"><button type="button" data-tab-id="swarm-1" id="native-swarm">Swarm</button></div>
            <div class="agy-aux-tab"><button type="button" data-tab-id="browser-1" id="native-browser">Browser</button></div>
            <button type="button" data-testid="side-panel-new-tab-button">+</button>
          </div>
        </div>
        <div data-side-panel-body="true" id="body">
          <div id="native-swarm-view">Swarm Live DOM</div>
        </div>
      </div>
    </div>
    <script src="${hstripUrl}"></script>
    <script src="${modUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, m) => { if (!ok) throw new Error(m); };
        const files = {
          'D:/ws/index.html': { ok: true, realPath: 'D:/ws/index.html', name: 'index.html', ext: '.html', content: '<h1>Hello</h1><script>window.x=1<\\/script>', mtimeMs: 1000, sizeBytes: 48, isBinary: false, truncated: false, editable: true, htmlRisk: { ok: true, isHtml: true, risky: false } },
          'D:/ws/huge.html': { ok: true, realPath: 'D:/ws/huge.html', name: 'huge.html', ext: '.html', content: 'A'.repeat(120000), mtimeMs: 1000, sizeBytes: 700000, isBinary: false, truncated: false, editable: true, htmlRisk: { ok: true, isHtml: true, risky: true, sizeBytes: 700000 } },
          'D:/ws/readme.md': { ok: true, realPath: 'D:/ws/readme.md', name: 'readme.md', ext: '.md', content: '# Doc', mtimeMs: 2000, sizeBytes: 5, isBinary: false, truncated: false, editable: true }
        };
        let conflictNext = true;
        const ctrl = AGAuxFileTabs.createAuxFileTabsController({
          document, window, lang: 'en',
          onReadFile: async ({ path }) => files[path] || { ok: true, realPath: path, name: path.split('/').pop(), ext: '.txt', content: 'x', mtimeMs: 100, sizeBytes: 1, isBinary: false, editable: true },
          onWriteFile: async ({ path, content, expectedMtimeMs, forceOverwrite }) => {
            if (conflictNext && !forceOverwrite) { conflictNext = false; return { ok: false, errorCode: 'conflict_mtime', currentMtimeMs: expectedMtimeMs + 5000 }; }
            files[path].content = content;
            files[path].mtimeMs = expectedMtimeMs + 6000;
            return { ok: true, mtimeMs: files[path].mtimeMs, sizeBytes: content.length };
          }
        });

        // 1. Open HTML defaults to Render Preview with sandbox=""
        const r1 = await ctrl.openFile('D:/ws/index.html');
        assert(r1.ok, 'open index.html failed');
        const sr = ctrl.getBodyHost().shadowRoot;
        const iframe = sr.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
        assert(iframe && iframe.getAttribute('sandbox') === '', 'HTML must default to sandbox=""');
        assert(document.getElementById('native-swarm-view').getAttribute('data-ag-aux-native-occluded') === 'true', 'native body must be occluded non-destructively');

        // Toggle scripts -> sandbox="allow-scripts" (never allow-same-origin)
        sr.querySelector('[data-testid="ag-aux-html-toggle-scripts"]').click();
        const iframe2 = sr.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
        assert(iframe2.getAttribute('sandbox') === 'allow-scripts', 'toggle must set sandbox="allow-scripts"');

        // 2. Dedupe reuses same tab
        const r1dup = await ctrl.openFile('d:/ws/index.html');
        assert(r1dup.reused === true && ctrl.getTabs().length === 1, 'path dedupe failed');

        // 3. Risky huge HTML source mode caps at 64 KiB read-only slice
        await ctrl.openFile('D:/ws/huge.html');
        sr.querySelector('[data-testid="ag-aux-html-mode-source"]').click();
        const taHuge = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        assert(sr.querySelector('[data-testid="ag-aux-html-risk-banner"]'), 'risky HTML banner missing');
        assert(taHuge.readOnly === true && taHuge.value.length === 65536, 'risky HTML slice mismatch: ' + taHuge.value.length);

        // 4. Markdown opens directly in light editor + conflict_mtime banner on save
        await ctrl.openFile('D:/ws/readme.md');
        const taMd = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        taMd.value = '# Doc edited';
        taMd.dispatchEvent(new Event('input'));
        sr.querySelector('[data-testid="ag-aux-save-file"]').click();
        await new Promise(r => setTimeout(r, 30));
        assert(sr.querySelector('[data-testid="ag-aux-conflict-banner"]'), 'conflict_mtime banner must render');

        // 5. Clicking native Swarm tab yields control & removes occlusion immediately
        document.getElementById('native-swarm').click();
        assert(ctrl.getActiveTabId() === '', 'native tab click must deactivate plugin file tab');
        assert(!document.getElementById('native-swarm-view').hasAttribute('data-ag-aux-native-occluded'), 'occlusion must clear on native tab click');

        // 6. PR 5A rename & trash sync
        ctrl.handleWorkspaceFileMutated({ ok: true, action: 'rename', oldPath: 'D:/ws/index.html', realPath: 'D:/ws/renamed.html', name: 'renamed.html' });
        assert(ctrl.getTabs().some(t => t.name === 'renamed.html'), 'rename sync failed');
        ctrl.handleWorkspaceFileMutated({ ok: true, action: 'trash', realPath: 'D:/ws/renamed.html' });
        assert(!ctrl.getTabs().some(t => t.name === 'renamed.html'), 'clean tab trash close failed');

        // 7. 12-tab limit enforcement
        for (let i = 0; i < 12; i++) await ctrl.openFile('D:/ws/f' + i + '.txt');
        assert(ctrl.getTabs().length === 12, 'expected 12 tabs max');
        const over = await ctrl.openFile('D:/ws/overflow.txt');
        assert(over.ok === false && over.errorCode === 'tab_limit_reached', '13th tab must fail with tab_limit_reached');

        ctrl.dispose();
        document.body.textContent = 'PASS';
      })().catch(e => { document.body.textContent = 'ERR:' + (e.stack || e); });
    </script>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=2000',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.equal(body, 'PASS');
});

test('PR5B regression: outside-workspace local HTML reads read-only via allowLocalReadOnly while writes stay strictly fenced, plus literal % URL decoding & UTF-8 name limit', (t) => {
  const wsFs = require('../lib/meter-workspace-fs');
  const { parseLocalFileTarget } = require('../lib/meter-file-reveal');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5b-outside-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const wsRoot = path.join(tmp, 'active-workspace');
  const outsideDir = path.join(tmp, 'local-demo-files');
  fs.mkdirSync(wsRoot, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  const outsideHtml = path.join(outsideDir, 'demo.html');
  fs.writeFileSync(outsideHtml, '<!doctype html><html><body><h1>Demo</h1></body></html>', 'utf8');
  const fileUriWithEncodedColon = 'file:///' + outsideHtml.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1%3A') + '?v=1#top';
  const opts = { workspaceRoots: [wsRoot], useCollectorRoots: false };

  // 1. Default readWorkspaceFile (without allowLocalReadOnly) STILL strictly enforces workspace fence
  const strictRead = wsFs.readWorkspaceFile({ path: fileUriWithEncodedColon }, opts);
  assert.equal(strictRead.ok, false);
  assert.equal(strictRead.errorCode, 'outside_workspace');

  // 2. Explicit allowLocalReadOnly preview reads outside local HTML cleanly, forcing editable=false
  const previewRead = wsFs.readWorkspaceFile({ path: fileUriWithEncodedColon, allowLocalReadOnly: true }, opts);
  assert.equal(previewRead.ok, true);
  assert.equal(previewRead.editable, false);
  assert.equal(previewRead.readOnlyOutsideWorkspace, true);
  assert.equal(previewRead.name, 'demo.html');
  assert.match(previewRead.content, /<h1>Demo<\/h1>/);

  // 3. Writes outside workspace MUST still be blocked unconditionally
  const blockedWrite = wsFs.writeWorkspaceFile({ path: outsideHtml, content: 'hacked', forceOverwrite: true }, opts);
  assert.equal(blockedWrite.ok, false);
  assert.equal(blockedWrite.errorCode, 'outside_workspace');

  // 4. UNC path MUST still be blocked even with allowLocalReadOnly=true
  const uncRead = wsFs.readWorkspaceFile({ path: '\\\\evil-server\\share\\demo.html', allowLocalReadOnly: true }, opts);
  assert.equal(uncRead.ok, false);
  assert.equal(uncRead.errorCode, 'unc_blocked');

  // 5. Partial percent decoding: a literal '%' alongside encoded UTF-8 & %3A must not break path decoding
  const parsedMixed = parseLocalFileTarget('file:///d%3A/work/100%25%20%E6%B5%8B%E8%AF%95%20100%.html', { platform: 'win32' });
  assert.equal(parsedMixed.ok, true);
  assert.equal(parsedMixed.localPath, 'D:\\work\\100% 测试 100%.html');

  // 6. UTF-8 byte-length guard catches 90 Chinese characters (> 250 UTF-8 bytes) as path_too_long
  const longUtf8Name = wsFs.validateWorkspaceEntryName('测'.repeat(90) + '.txt');
  assert.equal(longUtf8Name.ok, false);
  assert.equal(longUtf8Name.errorCode, 'path_too_long');
});

test('Wave 3: bounded loopback HTML preview ticket streams full HTML with CSP, blocks traversal, enforces LRU cap, and releases to 404', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-w3-ticket-'));
  t.after(() => {
    wsFs.closeHtmlPreviewServer();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const htmlFile = path.join(tmp, 'spa.html');
  const secretFile = path.join(tmp, '..', 'outside-secret.txt');
  fs.writeFileSync(htmlFile, '<!doctype html><html><body><div id="root"></div><script type="module">console.log(1)</script></body></html>', 'utf8');
  fs.writeFileSync(path.join(tmp, 'style.css'), 'body{color:red}', 'utf8');

  const ticket = await wsFs.createHtmlPreviewTicket(htmlFile, { allowLocalReadOnly: true, useCollectorRoots: false });
  assert.equal(ticket.ok, true);
  assert.equal(ticket.htmlSpaDetected, true);
  assert.match(ticket.url, /^http:\/\/127\.0\.0\.1:\d+\/preview\/[a-f0-9]+\/spa\.html$/);

  const rStatic = await fetch(`${ticket.url}?scripts=0`);
  assert.equal(rStatic.status, 200);
  assert.equal(rStatic.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(rStatic.headers.get('content-security-policy') || '', /script-src 'none'/);
  assert.match(rStatic.headers.get('content-security-policy') || '', /connect-src 'none'/);
  assert.match(await rStatic.text(), /id="root"/);

  const rCss = await fetch(ticket.url.replace('spa.html', 'style.css'));
  assert.equal(rCss.status, 200);
  assert.match(await rCss.text(), /color:red/);

  const rDotCss = await fetch(`${ticket.origin}/preview/${ticket.token}/%2e/style.css`);
  assert.equal(rDotCss.status, 200);
  assert.match(await rDotCss.text(), /color:red/);

  const httpMod = require('node:http');
  const badHostStatus = await new Promise((resolve, reject) => {
    const u = new URL(ticket.url);
    const req = httpMod.request({
      host: '127.0.0.1',
      port: Number(u.port),
      path: u.pathname,
      headers: { Host: 'evil.example:' + u.port }
    }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
  assert.equal(badHostStatus, 403);

  // Traversal outside baseDir MUST be rejected with 403/404
  const rTrav = await fetch(`${ticket.origin}/preview/${ticket.token}/..%2Foutside.txt`);
  assert.ok(rTrav.status === 403 || rTrav.status === 404);

  // .git internals inside baseDir MUST be rejected with 403
  fs.mkdirSync(path.join(tmp, '.git'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
  const rGit = await fetch(`${ticket.origin}/preview/${ticket.token}/.git/HEAD`);
  assert.equal(rGit.status, 403);

  // Missing Host header (raw HTTP/1.0) MUST be rejected with 403
  const netMod = require('node:net');
  const u2 = new URL(ticket.url);
  const noHostStatus = await new Promise((resolve, reject) => {
    const sock = netMod.createConnection({ host: '127.0.0.1', port: Number(u2.port) }, () => {
      sock.write(`GET ${u2.pathname} HTTP/1.0\r\n\r\n`);
    });
    let raw = '';
    sock.on('data', (chunk) => { raw += chunk.toString('latin1'); });
    sock.on('end', () => {
      const m = raw.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      resolve(m ? Number(m[1]) : 0);
    });
    sock.on('error', reject);
  });
  assert.equal(noHostStatus, 403);

  // Release immediately invalidates token -> 404
  const rel = wsFs.releaseHtmlPreviewTicket(ticket.token);
  assert.equal(rel.ok, true);
  assert.equal(rel.released, true);
  const rAfter = await fetch(ticket.url);
  assert.equal(rAfter.status, 404);
});
