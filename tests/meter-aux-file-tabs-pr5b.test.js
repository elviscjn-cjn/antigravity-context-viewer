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
          'D:/ws/notes.txt': { ok: true, realPath: 'D:/ws/notes.txt', name: 'notes.txt', ext: '.txt', content: '# Doc', mtimeMs: 2000, sizeBytes: 5, isBinary: false, truncated: false, editable: true }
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

        // 4. Plain text opens directly in light editor + conflict_mtime banner on save
        await ctrl.openFile('D:/ws/notes.txt');
        const taTxt = sr.querySelector('[data-testid="ag-aux-text-editor"]');
        taTxt.value = '# Doc edited';
        taTxt.dispatchEvent(new Event('input'));
        sr.querySelector('[data-testid="ag-aux-save-file"]').click();
        await new Promise(r => setTimeout(r, 30));
        assert(sr.querySelector('[data-testid="ag-aux-conflict-banner"]'), 'conflict_mtime banner must render');

        // 4b. Markdown & PDF MUST unconditionally pass through to host native viewer (never hijacked)
        for (const pt of ['D:/ws/readme.md', 'D:/ws/report.pdf', 'file:///D:/ws/manual.pdf#page=2', 'file:///D:/ws/spec%231.PDF?dl=1']) {
          const rPt = await ctrl.openFile(pt);
          assert(rPt && rPt.ok === false && rPt.errorCode === 'native_passthrough' && rPt.passthrough === true, 'expected native_passthrough for ' + pt);
        }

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

  // Interior symlink/junction inside baseDir pointing to .git MUST also be rejected with 403
  const gitAlias = path.join(tmp, 'pub-leak');
  fs.symlinkSync(path.join(tmp, '.git'), gitAlias, process.platform === 'win32' ? 'junction' : 'dir');
  const rGitAlias = await fetch(`${ticket.origin}/preview/${ticket.token}/pub-leak/HEAD`);
  assert.equal(rGitAlias.status, 403);

  // Static ticket MUST NEVER escalate CSP to allow scripts via untrusted ?scripts=1 query param
  const rEscalated = await fetch(`${ticket.url}?scripts=1`);
  assert.equal(rEscalated.status, 200);
  assert.match(rEscalated.headers.get('content-security-policy') || '', /script-src 'none'/);
  assert.match(rEscalated.headers.get('content-security-policy') || '', /connect-src 'none'/);

  // Explicitly authorized script ticket DOES grant isolated loopback script CSP
  const scriptTicket = await wsFs.createHtmlPreviewTicket(htmlFile, { allowLocalReadOnly: true, allowScripts: true, useCollectorRoots: false });
  assert.equal(scriptTicket.ok, true);
  assert.equal(scriptTicket.allowScripts, true);
  const rScriptsOk = await fetch(`${scriptTicket.url}?scripts=1`);
  assert.equal(rScriptsOk.status, 200);
  assert.match(rScriptsOk.headers.get('content-security-policy') || '', /script-src 'self'/);
  wsFs.releaseHtmlPreviewTicket(scriptTicket.token);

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

test('PR5B regression 2: Windows backslash parent dir rename/move/trash sync, async saveTab typing preservation, mid-flight ticket release & junction dedupe', async () => {
  const auxMod = require('../src/renderer/aux-file-tabs');
  const makeMiniEl = (tag = 'div') => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      style: { cssText: '' },
      hidden: false,
      disabled: false,
      value: '',
      textContent: '',
      innerHTML: '',
      isConnected: true,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter(f => f !== fn));
      },
      dispatch(type, ev = {}) {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      appendChild(c) {
        c.parentElement = el;
        el.children.push(c);
        return c;
      },
      append(...nodes) { for (const n of nodes) el.appendChild(n); },
      insertBefore(c, ref) {
        c.parentElement = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, c);
        else el.children.push(c);
        return c;
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter(x => x !== el);
          el.parentElement = null;
        }
      },
      attachShadow() {
        el.shadowRoot = makeMiniEl('#shadow');
        return el.shadowRoot;
      },
      querySelectorAll(sel) {
        const out = [];
        const match = (n) => {
          if (sel === '.root') return n.className === 'root';
          if (sel === '[data-testid="ag-aux-text-editor"]') return n.getAttribute('data-testid') === 'ag-aux-text-editor';
          if (sel === '[data-testid="ag-aux-save-file"]') return n.getAttribute('data-testid') === 'ag-aux-save-file';
          if (sel === '[data-ag-aux-file-tab-wrap="true"]') return n.getAttribute('data-ag-aux-file-tab-wrap') === 'true';
          if (sel === '[data-ag-aux-native-occluded="true"]') return n.getAttribute('data-ag-aux-native-occluded') === 'true';
          return false;
        };
        const walk = (root) => {
          for (const c of root.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      closest() { return null; }
    };
    return el;
  };

  const stripEl = makeMiniEl('div');
  stripEl.setAttribute('data-side-panel-strip', 'true');
  const bodyEl = makeMiniEl('div');
  bodyEl.setAttribute('data-side-panel-body', 'true');
  const doc = {
    createElement: makeMiniEl,
    querySelector(sel) {
      if (sel.includes('data-side-panel-strip')) return stripEl;
      if (sel.includes('data-side-panel-body')) return bodyEl;
      return null;
    },
    querySelectorAll(sel) {
      return [...stripEl.querySelectorAll(sel), ...bodyEl.querySelectorAll(sel)];
    }
  };
  const win = { getComputedStyle: () => ({ position: 'relative' }) };

  let resolveWrite;
  let resolveTicket;
  const releasedTokens = [];
  const createdTicketCalls = [];
  const ctrl = auxMod.createAuxFileTabsController({
    document: doc,
    window: win,
    getConversationKey: () => 'conv-win-1',
    onReadFile: async ({ path: p }) => {
      // Simulate junction alias C:\link\app.js resolving to D:\ws\src\app.js
      const real = p.startsWith('C:\\link\\') ? p.replace('C:\\link\\', 'D:\\ws\\src\\') : p;
      const name = real.split(/[\\/]/).pop();
      return {
        ok: true,
        realPath: real,
        workspaceRoot: 'D:\\ws',
        name,
        ext: path.extname(name),
        content: 'v1',
        mtimeMs: 1000,
        sizeBytes: 2,
        editable: true,
        isBinary: false
      };
    },
    onWriteFile: () => new Promise(r => { resolveWrite = r; }),
    onWorkspaceFs: async (req) => {
      if (req.action === 'createHtmlPreviewTicket') {
        createdTicketCalls.push(req);
        return new Promise(r => { resolveTicket = r; });
      }
      if (req.action === 'releaseHtmlPreviewTicket') {
        releasedTokens.push(req.token);
        return { ok: true, released: true };
      }
      return { ok: true };
    }
  });

  // 1. Open Windows file + reopen via junction alias -> deduplicates to single tab
  const r1 = await ctrl.openFile('D:\\ws\\src\\app.js', { workspaceRoot: 'D:\\ws' });
  assert.equal(r1.ok, true);
  const rDup = await ctrl.openFile('C:\\link\\app.js', { workspaceRoot: 'D:\\ws' });
  assert.equal(rDup.reused, true);
  assert.equal(ctrl.getTabs().length, 1);

  // 2. Async saveTab: user continues typing while write is in-flight -> tab MUST remain dirty after save resolves
  const host = ctrl.getBodyHost();
  const ta = host.shadowRoot.querySelector('[data-testid="ag-aux-text-editor"]');
  ta.value = 'v2-saved';
  ta.dispatch('input');
  assert.equal(ctrl.getTabs()[0].dirty, true);
  const saveBtn = host.shadowRoot.querySelector('[data-testid="ag-aux-save-file"]');
  saveBtn.dispatch('click');
  // User types v3 BEFORE write finishes
  const taDuringSave = host.shadowRoot.querySelector('[data-testid="ag-aux-text-editor"]');
  taDuringSave.value = 'v3-unsaved';
  taDuringSave.dispatch('input');
  resolveWrite({ ok: true, mtimeMs: 2000, sizeBytes: 8 });
  await new Promise(r => setImmediate(r));
  assert.equal(ctrl.getTabs()[0].dirty, true, 'typing during async save must keep tab dirty');

  // 3. Windows backslash parent directory rename & move & trash propagate to descendant tabs
  ctrl.handleWorkspaceFileMutated({ ok: true, action: 'rename', oldPath: 'D:\\ws\\src', realPath: 'D:\\ws\\lib', name: 'lib' });
  assert.equal(ctrl.getTabs()[0].realPath, 'D:\\ws\\lib\\app.js');
  ctrl.handleWorkspaceFileMutated({ ok: true, action: 'move', items: [{ oldPath: 'D:\\ws\\lib', realPath: 'D:\\ws\\pkg\\lib', name: 'lib' }] });
  assert.equal(ctrl.getTabs()[0].realPath, 'D:\\ws\\pkg\\lib\\app.js');
  // Dirty tab under trashed Windows directory stays open (marked deleted) rather than silently discarded; clean tab closes
  ctrl.handleWorkspaceFileMutated({ ok: true, action: 'trash', realPath: 'D:\\ws\\pkg' });
  assert.equal(ctrl.getTabs().length, 1);

  // Open a clean Windows child file and trash its parent -> auto-closes
  await ctrl.openFile('D:\\ws\\clean-dir\\note.txt', { workspaceRoot: 'D:\\ws' });
  assert.equal(ctrl.getTabs().length, 2);
  ctrl.handleWorkspaceFileMutated({ ok: true, action: 'trash', realPath: 'D:\\ws\\clean-dir' });
  assert.equal(ctrl.getTabs().length, 1);

  // 4. Mid-flight close of HTML tab releases orphaned preview ticket immediately when createHtmlPreviewTicket resolves
  const htmlOpenPromise = ctrl.openFile('D:\\ws\\demo.html', { workspaceRoot: 'D:\\ws' });
  await new Promise(r => setImmediate(r));
  const htmlTab = ctrl.getTabs().find(t => t.name === 'demo.html');
  assert.ok(htmlTab);
  ctrl.closeTab(htmlTab.id, true);
  resolveTicket({ ok: true, token: 'orphan-tok-123', url: 'http://127.0.0.1:12345/preview/orphan-tok-123/demo.html', allowScripts: false });
  await htmlOpenPromise;
  assert.ok(releasedTokens.includes('orphan-tok-123'), 'orphaned HTML preview ticket must be released on mid-flight tab close');

  ctrl.dispose();
});

test('PR5B regression 3: createHtmlPreviewTicket enforces singleFileOnly (403 siblings) on unsafe roots, junction-mounted homedir, SVG CSP & rapid toggleScripts race', async (t) => {
  const wsFs = require('../lib/meter-workspace-fs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pr5b-unsafe-root-'));
  t.after(() => {
    wsFs.closeHtmlPreviewServer();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  // 1. Injected unsafe homeDir root: entry HTML loads (200), sibling assets MUST return 403
  const fakeHomeReal = path.join(tmp, 'real-home');
  const fakeHomeLink = path.join(tmp, 'link-home');
  fs.mkdirSync(fakeHomeReal, { recursive: true });
  const entryHtml = path.join(fakeHomeReal, 'index.html');
  const siblingSecret = path.join(fakeHomeReal, 'secret.txt');
  const siblingSvg = path.join(fakeHomeReal, 'icon.svg');
  fs.writeFileSync(entryHtml, '<!doctype html><html><body><h1>Home Entry</h1></body></html>', 'utf8');
  fs.writeFileSync(siblingSecret, 'TOP_SECRET_CREDENTIAL', 'utf8');
  fs.writeFileSync(siblingSvg, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

  const homeTicket = await wsFs.createHtmlPreviewTicket(entryHtml, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    homeDir: fakeHomeReal
  });
  assert.equal(homeTicket.ok, true);
  assert.equal(homeTicket.singleFileOnly, true, 'unsafe homeDir root must enforce singleFileOnly');
  const rHomeEntry = await fetch(homeTicket.url);
  assert.equal(rHomeEntry.status, 200);
  const rHomeSibling = await fetch(`${homeTicket.origin}/preview/${homeTicket.token}/secret.txt`);
  assert.equal(rHomeSibling.status, 403, 'sibling file on unsafe homeDir root must return 403');
  wsFs.releaseHtmlPreviewTicket(homeTicket.token);

  // 2. Junction/symlink-mounted homedir (e.g. C:\\Users\\Alice -> D:\\Users\\Alice) MUST NOT bypass singleFileOnly
  fs.symlinkSync(fakeHomeReal, fakeHomeLink, process.platform === 'win32' ? 'junction' : 'dir');
  const junctionHomeTicket = await wsFs.createHtmlPreviewTicket(path.join(fakeHomeLink, 'index.html'), {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    homeDir: fakeHomeLink
  });
  assert.equal(junctionHomeTicket.ok, true);
  assert.equal(junctionHomeTicket.singleFileOnly, true, 'junction-mounted homeDir must still enforce singleFileOnly after realpath resolution');
  const rJunctionSibling = await fetch(`${junctionHomeTicket.origin}/preview/${junctionHomeTicket.token}/secret.txt`);
  assert.equal(rJunctionSibling.status, 403, 'sibling file under junction-mounted homeDir must return 403');
  wsFs.releaseHtmlPreviewTicket(junctionHomeTicket.token);

  // 3. Injected unsafeRoots subtree also enforces singleFileOnly + 403 sibling
  const nestedUnsafe = path.join(tmp, 'sys-root', 'sub');
  fs.mkdirSync(nestedUnsafe, { recursive: true });
  const nestedHtml = path.join(nestedUnsafe, 'page.html');
  fs.writeFileSync(nestedHtml, '<!doctype html><html><body>Nested</body></html>', 'utf8');
  fs.writeFileSync(path.join(nestedUnsafe, 'sib.js'), 'console.log("sib")', 'utf8');
  const unsafeSubTicket = await wsFs.createHtmlPreviewTicket(nestedHtml, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    unsafeRoots: [path.join(tmp, 'sys-root')]
  });
  assert.equal(unsafeSubTicket.ok, true);
  assert.equal(unsafeSubTicket.singleFileOnly, true);
  assert.equal((await fetch(unsafeSubTicket.url)).status, 200);
  assert.equal((await fetch(`${unsafeSubTicket.origin}/preview/${unsafeSubTicket.token}/sib.js`)).status, 403);
  wsFs.releaseHtmlPreviewTicket(unsafeSubTicket.token);

  // 4. Safe directory allows sibling assets AND enforces script-src 'none' CSP on served .svg files even when allowScripts=true
  const safeDir = path.join(tmp, 'safe-demo');
  fs.mkdirSync(safeDir, { recursive: true });
  const safeHtml = path.join(safeDir, 'demo.html');
  fs.writeFileSync(safeHtml, '<!doctype html><html><body><img src="vec.svg"></body></html>', 'utf8');
  fs.writeFileSync(path.join(safeDir, 'vec.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>evil()</script></svg>', 'utf8');
  const safeTicket = await wsFs.createHtmlPreviewTicket(safeHtml, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    allowScripts: true
  });
  assert.equal(safeTicket.ok, true);
  assert.equal(safeTicket.singleFileOnly, false);
  const rSvg = await fetch(`${safeTicket.origin}/preview/${safeTicket.token}/vec.svg`);
  assert.equal(rSvg.status, 200);
  assert.match(rSvg.headers.get('content-security-policy') || '', /script-src 'none'/, 'served SVG asset must enforce script-src none CSP');
  assert.match(rSvg.headers.get('content-security-policy') || '', /connect-src 'none'/);
  assert.match(rSvg.headers.get('content-security-policy') || '', /object-src 'none'/, 'served SVG asset must enforce object-src none CSP');
  wsFs.releaseHtmlPreviewTicket(safeTicket.token);

  // 4b. Shared parent directory (e.g. Users parent of homeDir), tmpDir root itself, and un-realpathed junction-to-homeDir
  // must all be flagged as unsafe roots (singleFileOnly=true), while subdirs under tmpDir remain safe
  assert.equal(wsFs.isUnsafeWorkspaceRoot(fakeHomeLink, process.platform, { homeDir: fakeHomeReal }), true, 'junction pointing to homeDir must be treated as unsafe root');
  assert.equal(wsFs.isUnsafeWorkspaceRoot(tmp, process.platform, { homeDir: fakeHomeReal }), true, 'parent dir of homeDir (e.g. C:\\Users or /home) must be unsafe root');
  assert.equal(wsFs.isUnsafeWorkspaceRoot(os.tmpdir(), process.platform), true, 'shared OS tmpDir root itself must be unsafe root');
  assert.equal(wsFs.isUnsafeWorkspaceRoot(safeDir, process.platform), false, 'dedicated subdir inside tmpDir must remain safe');

  // 5. Rapid toggleScripts (false -> true -> false) while first ticket refresh is in-flight must discard stale allowScripts:true ticket
  const makeMiniEl = (tag = 'div') => {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHtml = '';
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      children: [],
      parentElement: null,
      style: { cssText: '' },
      hidden: false,
      disabled: false,
      value: '',
      textContent: '',
      isConnected: true,
      get innerHTML() { return _innerHtml; },
      set innerHTML(v) { _innerHtml = String(v || ''); if (!_innerHtml) el.children = []; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter(f => f !== fn));
      },
      dispatch(type, ev = {}) {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      append(...nodes) { for (const n of nodes) el.appendChild(n); },
      insertBefore(c, ref) {
        c.parentElement = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, c);
        else el.children.push(c);
        return c;
      },
      remove() {
        if (el.parentElement) {
          el.parentElement.children = el.parentElement.children.filter(x => x !== el);
          el.parentElement = null;
        }
      },
      attachShadow() { el.shadowRoot = makeMiniEl('#shadow'); return el.shadowRoot; },
      querySelectorAll(sel) {
        const out = [];
        const match = (n) => {
          if (sel === '.root') return n.className === 'root';
          const m = sel.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
          if (m) return n.getAttribute(m[1]) === m[2];
          return false;
        };
        const walk = (root) => {
          for (const c of root.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      closest() { return null; }
    };
    return el;
  };
  const stripEl = makeMiniEl('div');
  stripEl.setAttribute('data-side-panel-strip', 'true');
  const bodyEl = makeMiniEl('div');
  bodyEl.setAttribute('data-side-panel-body', 'true');
  const doc = {
    createElement: makeMiniEl,
    querySelector(sel) {
      if (sel.includes('data-side-panel-strip')) return stripEl;
      if (sel.includes('data-side-panel-body')) return bodyEl;
      return null;
    },
    querySelectorAll(sel) { return [...stripEl.querySelectorAll(sel), ...bodyEl.querySelectorAll(sel)]; }
  };
  const win = { getComputedStyle: () => ({ position: 'relative' }) };
  const auxMod = require('../src/renderer/aux-file-tabs');
  const pendingResolvers = [];
  const released = [];
  let seq = 0;
  const ctrl = auxMod.createAuxFileTabsController({
    document: doc,
    window: win,
    lang: 'en',
    onReadFile: async () => ({
      ok: true,
      realPath: 'D:\\ws\\spa.html',
      workspaceRoot: 'D:\\ws',
      name: 'spa.html',
      ext: '.html',
      content: '<!doctype html><html><body><div id="root"></div><script>1</script></body></html>',
      mtimeMs: 1000,
      sizeBytes: 80,
      editable: true,
      isBinary: false,
      htmlSpaDetected: true
    }),
    onWorkspaceFs: async (req) => {
      if (req.action === 'createHtmlPreviewTicket') {
        const idx = ++seq;
        if (idx === 1) {
          return { ok: true, token: 'tok-initial-static', url: 'http://127.0.0.1:9999/preview/tok-initial-static/spa.html', allowScripts: false };
        }
        return new Promise((resolve) => pendingResolvers.push({ req, resolve, idx }));
      }
      if (req.action === 'releaseHtmlPreviewTicket') {
        released.push(req.token);
        return { ok: true, released: true };
      }
      return { ok: true };
    }
  });
  await ctrl.openFile('D:\\ws\\spa.html', { workspaceRoot: 'D:\\ws' });
  const toggleBtn1 = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-toggle-scripts"]');
  toggleBtn1.dispatch('click'); // false -> true (in-flight #2)
  await new Promise((r) => setImmediate(r));
  // Rapidly click again before #2 resolves: true -> false (must trigger #3 even though tab.previewTicket is null!)
  const toggleBtn2 = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-toggle-scripts"]');
  toggleBtn2.dispatch('click');
  await new Promise((r) => setImmediate(r));
  assert.equal(pendingResolvers.length, 2, 'second rapid toggle must issue a fresh ticket refresh while first is in-flight');
  assert.equal(pendingResolvers[0].req.allowScripts, true);
  assert.equal(pendingResolvers[1].req.allowScripts, false);
  // Resolve #3 (allowScripts: false) first, then stale #2 (allowScripts: true) arrives late
  pendingResolvers[1].resolve({ ok: true, token: 'tok-final-static', url: 'http://127.0.0.1:9999/preview/tok-final-static/spa.html', allowScripts: false });
  await new Promise((r) => setImmediate(r));
  pendingResolvers[0].resolve({ ok: true, token: 'tok-stale-scripts', url: 'http://127.0.0.1:9999/preview/tok-stale-scripts/spa.html', allowScripts: true });
  await new Promise((r) => setImmediate(r));
  assert.ok(released.includes('tok-stale-scripts'), 'stale late-resolving allowScripts:true ticket must be released immediately');
  assert.equal(ctrl.getTabs()[0].allowScripts, false);

  // 6. Reverse resolution order: stale toggle (#4, allowScripts:true) resolves BEFORE newer toggle (#5, allowScripts:false)
  // Stale call MUST NOT re-render tab body with empty previewTicket (which would flash truncated srcdoc fallback)!
  pendingResolvers.length = 0;
  const toggleBtn3 = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-toggle-scripts"]');
  toggleBtn3.dispatch('click'); // false -> true (#4)
  await new Promise((r) => setImmediate(r));
  const toggleBtn4 = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-toggle-scripts"]');
  toggleBtn4.dispatch('click'); // true -> false (#5)
  await new Promise((r) => setImmediate(r));
  assert.equal(pendingResolvers.length, 2);
  // Resolve stale #4 FIRST while #5 is still pending
  pendingResolvers[0].resolve({ ok: true, token: 'tok-stale-first', url: 'http://127.0.0.1:9999/preview/tok-stale-first/spa.html', allowScripts: true });
  await new Promise((r) => setImmediate(r));
  assert.ok(released.includes('tok-stale-first'), 'early-resolving superseded ticket must be released immediately');
  const iframeMidFlight = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
  assert.equal(iframeMidFlight?.srcdoc || '', '', 'superseded toggleScripts call must NOT re-render into truncated srcdoc fallback while newer ticket is in-flight');
  // Now resolve #5 (final static ticket)
  pendingResolvers[1].resolve({ ok: true, token: 'tok-final-after', url: 'http://127.0.0.1:9999/preview/tok-final-after/spa.html', allowScripts: false });
  await new Promise((r) => setImmediate(r));
  const iframeFinal = ctrl.getBodyHost().shadowRoot.querySelector('[data-testid="ag-aux-html-sandbox-iframe"]');
  assert.ok(String(iframeFinal?.src || '').includes('tok-final-after'));
  ctrl.dispose();
});

test('Wave R1: isNativePassthroughFile + real Chromium auto-expand [data-testid="toggle-aux-sidebar"] (excluding left sidebar-toggle) + dock_to_left fallback + zero-hijack PDF/MD', (t) => {
  // Pure unit checks for isNativePassthroughFile edge cases
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\docs\\manual.pdf'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\C# Projects\\guide.pdf'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\C# Projects\\guide.pdf#page=2'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\ws\\notes#1.md'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\ws\\notes#1.md#heading'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\ws\\v1.2#draft.pdf'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('file:///D:/docs/manual.pdf#page=3'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('file:///D:/C%23%20Projects/guide.pdf#page=2'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('file:///D:/docs/my%20doc%231.PDF?download=1#zoom=100'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('docs/README.md'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('guide.markdown'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('spec.mdx'), true);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\C# Projects\\notes.txt#ref.pdf'), false);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\docs\\report.pdf.exe'), false);
  assert.equal(auxFileTabs.isNativePassthroughFile('D:\\docs\\demo.html'), false);
  assert.equal(auxFileTabs.isNativePassthroughFile(''), false);

  const { execFileSync } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const browser = [
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].find(p => p && fs.existsSync(p));
  if (!browser) { t.skip('No Chromium/Edge available'); return; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r1-aux-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const htmlFile = path.join(tmp, 'r1-aux.html');
  const modUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/aux-file-tabs.js')).href;
  const hstripUrl = pathToFileURL(path.resolve(__dirname, '../src/renderer/hstrip-nav.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html><meta charset="utf-8">
    <header>
      <button type="button" data-testid="sidebar-toggle" aria-label="Toggle sidebar">Left</button>
      <button type="button" data-testid="toggle-aux-sidebar" aria-expanded="false" aria-label="Toggle right sidebar">Right</button>
    </header>
    <div id="aux-shell" data-side-panel-open="false"></div>
    <script src="${hstripUrl}"></script>
    <script src="${modUrl}"></script>
    <script>
      (async () => {
        const assert = (ok, m) => { if (!ok) throw new Error(m); };
        let leftClicks = 0;
        let rightClicks = 0;
        let readCalls = 0;
        const leftBtn = document.querySelector('[data-testid="sidebar-toggle"]');
        const rightBtn = document.querySelector('[data-testid="toggle-aux-sidebar"]');
        const shell = document.getElementById('aux-shell');
        leftBtn.addEventListener('click', () => { leftClicks += 1; });
        const mountAuxPanel = () => {
          shell.setAttribute('data-side-panel-open', 'true');
          rightBtn.setAttribute('aria-expanded', 'true');
          shell.innerHTML = '<div data-side-panel-focus-scope="true"><div data-side-panel-strip="true" style="width:420px;height:36px;"><div class="tabs-scroll"><div class="agy-aux-tab"><button type="button" data-tab-id="native-1">Native</button></div><button type="button" data-testid="side-panel-new-tab-button">+</button></div></div><div data-side-panel-body="true" style="position:relative;width:420px;height:360px;"><div id="native-body">Native</div></div></div>';
        };
        rightBtn.addEventListener('click', () => {
          rightClicks += 1;
          setTimeout(mountAuxPanel, 60);
        });

        const ctrl = AGAuxFileTabs.createAuxFileTabsController({
          document, window, lang: 'zh-CN',
          onReadFile: async ({ path }) => {
            readCalls += 1;
            return { ok: true, realPath: path, name: path.split('/').pop(), ext: '.html', content: '<h1>Expanded OK</h1>', mtimeMs: 1000, sizeBytes: 20, isBinary: false, editable: true, htmlRisk: { ok: true, isHtml: true, risky: false } };
          }
        });

        // 1. PDF/MD must NOT expand collapsed panel and must NOT call onReadFile
        const rPdf = await ctrl.openFile('file:///D:/ws/doc.pdf#page=2');
        assert(rPdf.ok === false && rPdf.errorCode === 'native_passthrough' && rPdf.passthrough === true, 'PDF passthrough failed');
        const rMd = await ctrl.openFile('D:/ws/README.md');
        assert(rMd.ok === false && rMd.errorCode === 'native_passthrough' && rMd.passthrough === true, 'MD passthrough failed');
        assert(rightClicks === 0 && leftClicks === 0 && readCalls === 0, 'passthrough must not click sidebar or read file');

        // 2. HTML file with collapsed right sidebar auto-clicks [data-testid="toggle-aux-sidebar"] (never sidebar-toggle) and mounts tab
        const rHtml = await ctrl.openFile('D:/ws/demo.html');
        assert(rHtml.ok === true, 'auto-expand openFile failed: ' + JSON.stringify(rHtml));
        assert(rightClicks === 1, 'expected exactly 1 click on toggle-aux-sidebar, got ' + rightClicks);
        assert(leftClicks === 0, 'must never click left sidebar-toggle');
        assert(ctrl.getTabs().length === 1 && ctrl.getTabs()[0].name === 'demo.html', 'tab must mount after auto-expand');

        // 3. dock_to_left fallback trigger (without toggle-aux-sidebar testid) also auto-expands
        ctrl.clearAllTabs();
        shell.setAttribute('data-side-panel-open', 'false');
        shell.innerHTML = '';
        rightBtn.remove();
        const dockBtn = document.createElement('button');
        dockBtn.type = 'button';
        dockBtn.setAttribute('data-icon', 'dock_to_left');
        dockBtn['__reactProps$test'] = { iconName: 'dock_to_left' };
        let dockClicks = 0;
        dockBtn.addEventListener('click', () => {
          dockClicks += 1;
          setTimeout(() => {
            shell.setAttribute('data-side-panel-open', 'true');
            shell.innerHTML = '<div data-side-panel-focus-scope="true"><div data-side-panel-strip="true" style="width:420px;height:36px;"><div class="tabs-scroll"><div class="agy-aux-tab"><button type="button" data-tab-id="native-2">Native</button></div></div></div><div data-side-panel-body="true" style="position:relative;width:420px;height:360px;"><div id="native-body-2">Native</div></div></div>';
          }, 50);
        });
        document.querySelector('header').appendChild(dockBtn);
        const rHtml2 = await ctrl.openFile('D:/ws/demo2.html');
        assert(rHtml2.ok === true && dockClicks === 1 && leftClicks === 0, 'dock_to_left fallback auto-expand failed');

        ctrl.dispose();
        document.body.textContent = 'PASS';
      })().catch(e => { document.body.textContent = 'ERR:' + (e.stack || e); });
    </script>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new', '--no-first-run', '--disable-gpu', '--no-proxy-server',
    '--user-data-dir=' + path.join(tmp, 'prof'), '--virtual-time-budget=3000',
    '--dump-dom', pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.equal(body, 'PASS');
});
