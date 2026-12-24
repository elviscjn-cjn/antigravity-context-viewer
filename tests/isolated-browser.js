'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, createHostFixtureHtml, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

async function openTestBrowser(t, homeDir, setupHost) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium browser');
    return null;
  }
  const dir = fs.mkdtempSync(path.join(homeDir, 'browser-'));
  const html = setupHost
    ? createHostFixtureHtml().replace('<body>', '<body data-fixture="ready">')
      .replace('<script src="/meter-renderer.js">', () => '<script>(' + setupHost.toString() + ')()</script><script src="/meter-renderer.js">')
    : '<!doctype html><html><body data-fixture="ready"></body></html>';
  const server = http.createServer((req, res) => {
    if (setupHost && ['/meter-core.js', '/meter-renderer.js'].includes(req.url)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      fs.createReadStream(path.join(__dirname, '..', 'lib', req.url.slice(1))).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-crash-reporter', '--disable-extensions', '--disable-sync', '--remote-debugging-port=0', '--user-data-dir=' + dir,
    '--window-size=1120,820', origin + '/'
  ], { stdio: 'ignore', windowsHide: true });
  let launchError;
  const closed = new Promise(resolve => proc.once('close', resolve));
  proc.on('error', err => { launchError = err; });
  let cdp;

  async function waitForShutdown(promise, ms) {
    let timer;
    try {
      await Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, ms); })]);
    } finally {
      clearTimeout(timer);
    }
  }
  t.after(async () => {
    if (cdp) {
      await waitForShutdown(Promise.race([closed, cdp.send('Browser.close').catch(() => {})]), 500);
      cdp.close();
      await waitForShutdown(closed, 1000);
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
      proc.kill();
      if (process.platform === 'win32') {
        try {
          spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch { /* Best-effort child tree termination for this test browser only. */ }
      }
      await waitForShutdown(closed, 1000);
    }
    proc.unref();
    if (path.basename(dir).startsWith('browser-')) {
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      } catch { /* Parent isolated profile exit hook will retry if briefly locked. */ }
    }
  });
  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    if (launchError) throw launchError;
    await delay(75);
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(entry => entry.type === 'page' && entry.url === origin + '/');
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch {  }
  }
  if (!cdp) throw new Error('Chromium did not load the local fixture');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && document.readyState === "complete"', 8000);
  const evaluate = expression => cdp.evaluate(expression);
  const waitFor = expression => waitForPageReady(cdp, 'Boolean(' + expression + ')', 9000);
  const click = async expression => {
    const point = await evaluate('(() => { const el = ' + expression + '; el.scrollIntoView({block:"center"});'
      + 'const b=el.getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2}; })()');
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  };
  const key = async key => {
    for (const type of ['keyDown', 'keyUp']) {
      await cdp.send('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode: key === 'Escape' ? 27 : 0 });
    }
  };
  return { cdp, origin, evaluate, waitFor, click, key };
}

module.exports = { openTestBrowser };
