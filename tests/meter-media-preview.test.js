'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isolateTestProfile } = require('./isolated-profile');
const { testBridges } = require('./isolated-bridges');
const profile = isolateTestProfile();
const { pathToFileURL } = require('node:url');
const { listSiblingMedia, readLocalMediaSlice, releaseMediaTicket } = require('../lib/meter-media-preview');

function mediaFixture() {
  const dir = fs.mkdtempSync(path.join(profile.homeDir, 'pictures-'));
  const put = (name, data = 'mock bytes') => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, data);
    return file;
  };
  return { dir, put };
}

test('local file links select the naturally sorted sibling set and retain the current item at the limit', async () => {
  const { put, dir } = mediaFixture();
  const file = put('Frame 11 #.png');
  for (const n of ['Frame 2.JPG', 'frame 3.webm', 'Frame 10.mkv', 'notes.txt', '.private.jpg', '~$temp.bmp']) put(n);
  fs.mkdirSync(path.join(dir, 'album.jpg'));
  const link = pathToFileURL(file).href + '#L2';
  const out = await listSiblingMedia(link);
  assert.equal(out.ok, true);
  assert.deepEqual(out.items.map(x => x.name), ['Frame 2.JPG', 'frame 3.webm', 'Frame 10.mkv', 'Frame 11 #.png']);
  assert.equal(out.items[out.index].path, file);
  const limited = await listSiblingMedia(link, { maxItems: 2 });
  assert.deepEqual(limited.items.map(x => x.name), ['Frame 10.mkv', 'Frame 11 #.png']);
  assert.equal(limited.truncated, true);
});

test('preview only reads regular local images of at most 20 MiB and returns SVG as image data', async t => {
  const { dir, put } = mediaFixture();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>throw 1</script></svg>';
  const file = put('safe #1.svg', svg);
  const withDoctype = put('export.svg', '<!doctype   svg>\n' + svg);
  assert.equal((await readLocalMediaSlice(withDoctype)).kind, 'image');
  assert.notEqual((await readLocalMediaSlice(put('not-svg.svg', '<!doctype html>\n' + svg))).kind, 'image');
  const info = await readLocalMediaSlice(pathToFileURL(file).href);
  assert.equal(info.mime, 'image/svg+xml');
  assert.equal(Buffer.from(info.base64, 'base64').toString(), svg);
  assert.equal(info.name, 'safe #1.svg');
  assert.equal(info.bytes, Buffer.byteLength(svg));
  assert.equal((await readLocalMediaSlice(file, { maxBytes: 16 })).reason, 'image_too_large');
  const big = put('huge.png', Buffer.from('89504e470d0a1a0a', 'hex'));
  fs.truncateSync(big, 20 * 1024 * 1024);
  assert.equal((await readLocalMediaSlice(big)).bytes, 20 * 1024 * 1024);
  fs.truncateSync(big, 20 * 1024 * 1024 + 1);
  const denied = await readLocalMediaSlice(big, { maxBytes: Number.MAX_SAFE_INTEGER });
  assert.equal(denied.reason, 'image_too_large');
  assert.equal(denied.base64, undefined);
  for (const invalid of ['file://server/temp/image.png', 'file:////server/temp/image.png',
    'file:///%5c%5cserver/share/image.png', '\\\\server\\pics\\x.jpg', '//server/pics/x.png',
    'https://example.org/a.png', 'data:image/png,xx', 'file:///image%00.png', 'file:///a%2fb.png',
    'foo.jpg', dir, put('code.html'), path.join(dir, 'missing.avif')]) {
    assert.equal((await listSiblingMedia(invalid)).ok, false);
    assert.equal((await readLocalMediaSlice(invalid)).ok, false);
  }
  const meta = await readLocalMediaSlice(put('image.psd'));
  assert.equal(meta.kind, 'metadata');
  assert.equal(meta.base64, undefined);
  assert.equal((await readLocalMediaSlice(put('not-a-picture.jpg'))).base64, undefined);
  const link = path.join(profile.homeDir, 'directory-link');
  fs.symlinkSync(dir, link, process.platform === 'win32' ? 'junction' : 'dir');
  const alias = path.join(link, path.basename(file));
  assert.equal((await readLocalMediaSlice(alias)).ok, false);
  assert.equal((await listSiblingMedia(alias)).ok, false);
});

test('a literal percent escape and a URI resolve to the same preview and reveal target', async () => {
  const { put } = mediaFixture();
  const file = put('图 1 # %20.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  put('图 1 #  .svg', 'not an image');
  const { parseLocalFileTarget } = require('../lib/meter-file-reveal');
  for (const target of [file, pathToFileURL(file).href + '#section']) {
    const data = await readLocalMediaSlice(target);
    assert.equal(data.kind, 'image');
    assert.equal(data.uri, pathToFileURL(file).href);
    assert.equal(path.relative(file, parseLocalFileTarget(data.uri).localPath), '');
  }
});

test('directory result is bounded even when the caller requests more than 500 entries', async () => {
  const { put } = mediaFixture();
  for (let i = 0; i < 507; ++i) put('item' + i + '.webp');
  const current = put('item999.heic');
  const out = await listSiblingMedia(current, { maxItems: 20000 });
  assert.equal(out.items.length, 500);
  assert.equal(out.items[499].path, current);
  assert.equal(out.index, 499);
  assert.deepEqual(out.items.slice(0, -1).map(x => x.name),
    Array.from({ length: 499 }, (_, i) => 'item' + (i + 8) + '.webp'));
  assert.equal(out.truncated, true);
});

test('video uses a revocable, origin-bound loopback ticket and supports single byte ranges without JSON video data', async t => {
  const { put } = mediaFixture();
  const bytes = Buffer.from('000000206674797069736f6d00000000', 'hex');
  const file = put('walk.mp4', bytes);
  const size = 256 * 1024 * 1024;
  fs.truncateSync(file, size);
  const origin = 'http://127.0.0.1:4488';
  const video = await readLocalMediaSlice(file, { origin });
  assert.equal(video.kind, 'video');
  const { releaseMediaTicket } = require('../lib/meter-media-preview');
  t.after(() => releaseMediaTicket(video.ticket));
  assert.match(video.url, /^http:\/\/127\.0\.0\.1:\d+\/media\/[0-9a-f]{64}$/);
  assert.ok(!video.base64 && JSON.stringify(video).length < 1024);
  const get = (range, options = {}) => fetch(video.url, { ...options, headers: {
    Origin: origin, ...(range ? { Range: range } : {}), ...options.headers
  } });
  assert.equal((await fetch(video.url, { method: 'HEAD' })).status, 403);
  assert.equal((await get('bytes=0-1', { headers: { Origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(video.url + 'x', { headers: { Origin: origin } })).status, 403);
  assert.equal((await get('', { method: 'POST' })).status, 405);
  const aborted = await get('bytes=0-');
  assert.equal(aborted.status, 206);
  await aborted.body.cancel();
  const head = await get('', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(size));
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert.equal(head.headers.get('access-control-allow-origin'), origin);
  assert.equal(head.headers.get('cache-control'), 'no-store');
  const first = await get('bytes=4-11');
  assert.equal(first.status, 206);
  assert.equal(first.headers.get('content-range'), 'bytes 4-11/' + size);
  assert.equal(first.headers.get('content-type'), 'video/mp4');
  assert.equal(await first.text(), 'ftypisom');
  for (const range of ['bytes=-2', 'bytes=' + (size - 2) + '-', 'bytes=' + (size - 2) + '-' + size]) {
    const tail = await get(range);
    assert.equal(tail.status, 206);
    assert.equal((await tail.arrayBuffer()).byteLength, 2);
  }
  for (const range of ['bytes=1-0', 'bytes=-0', 'bytes=', 'bytes=0-1,3-4', 'bytes=' + size + '-', 'foo']) {
    const bad = await get(range);
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get('content-range'), 'bytes */' + size);
  }
  fs.truncateSync(file, 32);
  assert.equal((await get('bytes=0-4')).status, 410);
  assert.equal(releaseMediaTicket(video.ticket).ok, true);
  await assert.rejects(get('bytes=0-4'));
  assert.equal((await readLocalMediaSlice(put('not-a-movie.mp4'))).kind, 'metadata');
});

test('all media transports enforce the host contract and reject renderer-supplied permissions', async t => {
  const { ipc, ide, live, origin } = await testBridges(t, profile);
  const { put } = mediaFixture();
  const file = put('media.svg', '<svg/>');
  for (const route of ['/list-sibling-media', '/read-local-media']) {
    const payload = { path: file, origin: 'https://example.org' };
    await assert.rejects(ipc(route, payload, { url: origin + '/frame' }), /主聊天窗口/);
    assert.equal((await live(route, payload, { Origin: 'https://example.org' })).status, 403);
    assert.equal((await live(route, payload, { 'X-AG-Context-Token': '' })).status, 403);
    const raw = await live(route, payload);
    assert.equal(raw.status, 200);
    for (const result of [await ipc(route, payload), await ide.dispatch(route, payload), await raw.json()]) {
      assert.equal(result.ok, true);
      if (route === '/read-local-media') assert.equal(result.kind, 'image');
      else assert.equal(result.items[0].name, 'media.svg');
    }
    const invalid = await ide.dispatch(route, { path: '//server/media.png' });
    assert.equal(invalid.ok, false);
  }
  const route = '/read-local-media';
  const request = { path: put('big.ogg', 'OggS0123456789'), origin: 'http://localhost:6754' };
  const reply = await (await live(route, request)).json();
  assert.equal(reply.kind, 'video');
  t.after(() => require('../lib/meter-media-preview').releaseMediaTicket(reply.ticket));
  assert.equal((await fetch(reply.url, { headers: { Origin: request.origin } })).status, 403);
  assert.equal((await fetch(reply.url, { headers: { Origin: origin } })).status, 200);
  assert.equal((await (await live(route, { release: reply.ticket })).json()).ok, true);
  await assert.rejects(fetch(reply.url, { headers: { Origin: origin } }));
});

test('Chromium: the local gallery is lazy, SVG stays an image, sibling navigation releases focus and handles fallback', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  const { put } = mediaFixture();
  const svg = put('item2.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="45">'
    + '<script>window.top.__injected=true</script><rect width="90" height="45"/></svg>');
  const raw = put('item10 #原样 %20.tiff');
  const siblings = await listSiblingMedia(svg);
  const responses = {};
  for (const file of [svg, raw]) {
    responses[file] = responses[pathToFileURL(file).href] = await readLocalMediaSlice(file);
  }
  await evaluate(source);
  await evaluate('window.samples=' + JSON.stringify({ siblings, responses, link: pathToFileURL(svg).href }));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<main data-testid="agent-response"><p><a id="local">item2</a>'
      + ' <a href="file://server/unsafe.png">remote</a></p><pre><a id="code">code</a></pre></main>'
      + '<p><a id="outside">outside</a></p><div data-testid="file-preview"><header data-testid="file-preview-toolbar"></header></div>';
    for (const el of document.querySelectorAll('#local,#code,#outside')) el.href = samples.link;
    document.querySelector('[data-testid="file-preview"]').dataset.uri = samples.link;
    window.reads = [];
    window.reveals = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      readMedia: async payload => { reads.push(payload); return samples.responses[payload.path]; },
      listSiblings: async () => samples.siblings,
      revealFile: async file => { reveals.push(file); return { ok: true }; }
    });
    viewer.start();
    window.gallery = () => document.querySelector('[data-ag-media-gallery]')?.shadowRoot;
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.action = name => modal()?.querySelector('[data-action="' + name + '"]');
  }.toString() + ')()');
  await waitFor('gallery()?.querySelector("details")');
  assert.deepEqual(await evaluate('[reads.length,document.querySelectorAll("[data-ag-media-gallery]").length]'), [0, 1]);
  await click('gallery().querySelector("summary")');
  await waitFor('gallery().querySelector("img")?.naturalWidth === 90');
  assert.equal(await evaluate('gallery().querySelector("svg") === null && !window.__injected'), true);
  await click('gallery().querySelector("img")');
  await waitFor('modal()?.querySelector("dialog[open] img")?.naturalHeight === 45');
  assert.equal(await evaluate('modal().querySelector("[data-progress]").textContent'), '1 / 2');
  await key('+');
  await key('r');
  assert.match(await evaluate('modal().querySelector("img").style.transform'), /rotate\(90deg\)/);
  await key('0');
  assert.match(await evaluate('modal().querySelector("img").style.transform'), /scale\(1\)/);
  await key('ArrowDown');
  await waitFor('modal()?.querySelector("[data-fallback]")?.textContent.includes("TIFF")');
  assert.equal(await evaluate('modal().querySelector("[data-progress]").textContent'), '2 / 2');
  await click('action("reveal")');
  const revealed = await evaluate('reveals.at(-1)');
  assert.equal(require('../lib/meter-file-reveal').parseLocalFileTarget(revealed).localPath, raw);
  await key('ArrowLeft');
  await waitFor('modal()?.querySelector("img")?.naturalWidth');
  await key('Escape');
  await waitFor('!modal()?.querySelector("dialog[open]")');
  assert.equal(await evaluate('gallery().activeElement?.tagName'), 'BUTTON');
  await click('document.querySelector("#local")');
  await waitFor('modal()?.querySelector("dialog[open]")');
  await click('action("close")');
  assert.equal(await evaluate('document.activeElement.id'), 'local');
  await click('document.querySelector("[data-ag-media-preview]")');
  await waitFor('modal()?.querySelector("dialog[open]")');
  await key('Escape');
  await evaluate('viewer.setConfig({mode:"off"})');
  await waitFor('!gallery()');
  await evaluate('viewer.setConfig({mode:"expanded"})');
  await waitFor('gallery()?.querySelector("img")?.naturalHeight === 45');
  await evaluate('viewer.dispose()');
  assert.equal(await evaluate('document.querySelectorAll("[data-ag-media-preview],[data-ag-media-gallery],[data-ag-media-lightbox]").length'), 0);
});

test('inline galleries default to counts, round-trip all three settings and preserve valid settings on bad input', () => {
  const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');
  const opts = { ...profile, agDir: fs.mkdtempSync(path.join(profile.homeDir, 'settings-')) };
  assert.equal(getPluginSettings(opts).inlineMediaMode, 'collapsed');
  for (const mode of ['expanded', 'collapsed', 'off']) {
    assert.equal(savePluginSettings({ inlineMediaMode: mode }, opts).ok, true);
    assert.equal(getPluginSettings(opts).inlineMediaMode, mode);
  }
  savePluginSettings({ uiPreferences: { inlineMediaMode: ['expanded'] } }, opts);
  assert.equal(getPluginSettings(opts).inlineMediaMode, 'off');
  savePluginSettings({ uiPreferences: { inlineMediaMode: 'expanded' } }, opts);
  assert.equal(getPluginSettings(opts).inlineMediaMode, 'expanded');
});

test('Chromium: upload navigation is scoped to a composer or one user message, including dynamic inserts', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    const src = 'data:image/svg+xml;base64,' + btoa('<svg width="32" height="32" xmlns="http://www.w3.org/2000/svg"/>');
    document.body.innerHTML = '<main data-testid="user-message"></main><div data-testid="user-message"></div>'
      + '<div class="surface-composer"></div><div data-testid="assistant-message"></div>';
    let id = 0;
    for (const scope of document.body.children) {
      if (scope.matches('[data-testid="assistant-message"]')) continue;
      for (let i = 0; i < 2; i++) {
        const img = new Image();
        img.src = src;
        img.id = img.alt = 'upload' + ++id;
        scope.append(img);
      }
    }
    const web = document.createElement('a');
    web.href = 'https://example.org';
    web.append(document.getElementById('upload1').cloneNode());
    web.firstChild.id = 'web-image';
    web.onclick = event => { event.preventDefault(); window.openedWebLink = true; };
    document.querySelector('main').append(web);
    window.calls = 0;
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k, readMedia: async () => { calls++; }, listSiblings: async () => { calls++; }
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.titleText = () => modal()?.querySelector('strong')?.textContent;
  }.toString() + ')()');
  await click('document.getElementById("web-image")');
  assert.equal(await evaluate('window.openedWebLink && !modal()'), true);
  for (const id of [1, 3, 5]) {
    await click('document.querySelector("#upload' + id + '")');
    await waitFor('titleText() === "upload' + id + '"');
    await key('ArrowRight');
    await waitFor('titleText() === "upload' + (id + 1) + '"');
    assert.equal(await evaluate('modal().querySelector("[data-progress]").textContent'), '2 / 2');
    await key('ArrowUp');
    assert.equal(await evaluate('titleText()'), 'upload' + id);
    await key('Escape');
  }
  await evaluate('document.querySelector("[data-testid=assistant-message]").innerHTML = '
    + JSON.stringify('<p id="stream"><a href="file:///work/a.avif">One</a></p>'));
  await waitFor('document.querySelector("[data-ag-media-gallery]")');
  await evaluate('document.querySelector("#stream a").href="file:///work/a.txt"');
  await waitFor('!document.querySelector("[data-ag-media-gallery]")');
  assert.equal(await evaluate('calls'), 0);
  await evaluate('viewer.dispose()');
});

test('Chromium: real WebM playback uses Range, speed and paused steps, snapshots stay local and tickets are returned', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key, origin } = page;
  const sample = await evaluate('(' + async function record() {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const output = new Promise(resolve => {
      recorder.ondataavailable = async event => {
        const data = await event.data.arrayBuffer();
        resolve(btoa(String.fromCharCode(...new Uint8Array(data))));
      };
    });
    recorder.start();
    for (let i = 0; i < 20; i++) {
      context.fillStyle = i % 2 ? '#c45' : '#ffeeba';
      context.fillRect(i * 8, 0, 8, 90);
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    recorder.stop();
    stream.getTracks().forEach(track => track.stop());
    return output;
  }.toString() + ')()');
  const file = mediaFixture().put('test.webm', Buffer.from(sample, 'base64'));
  const reply = await readLocalMediaSlice(file, { origin });
  t.after(() => require('../lib/meter-media-preview').releaseMediaTicket(reply.ticket));
  assert.equal(reply.kind, 'video');
  assert.ok(!reply.base64);
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('window.clip=' + JSON.stringify(reply));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<main data-testid="agent-response"><a href="file:///demo/test.webm">Open</a></main>';
    window.released = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k, listSiblings: async () => null,
      readMedia: async ({ release }) => release ? released.push(release) : clip
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.action = name => modal()?.querySelector('[data-action="' + name + '"]');
    window.video = () => modal()?.querySelector('video');
    HTMLAnchorElement.prototype.click = async function () {
      const blob = await (await fetch(this.href)).blob();
      window.snapshot = { file: this.download, type: blob.type, bytes: blob.size };
    };
  }.toString() + ')()');
  await click('document.querySelector("a")');
  await waitFor('video()?.videoWidth === 160');
  assert.deepEqual(await evaluate('Array.from(modal().querySelector("select").options,o=>o.value)'), ['0.5', '1', '1.25', '1.5', '2']);
  await evaluate('modal().querySelector("select").value="1.5"; modal().querySelector("select").dispatchEvent(new Event("change"));');
  assert.equal(await evaluate('video().playbackRate'), 1.5);
  assert.equal(await evaluate('action("pip").disabled === !Boolean(document.pictureInPictureEnabled && video().requestPictureInPicture)'), true);
  assert.equal(await evaluate('modal().activeElement.hasAttribute("data-stage")'), true);
  await key(' ');
  await waitFor('video()?.currentTime > 0.1 && action("nextFrame").disabled');
  await key(' ');
  await waitFor('video().paused && !action("previousFrame").disabled && video().readyState >= 2');
  const before = await evaluate('video().currentTime');
  await click('action("nextFrame")');
  await waitFor('!video().seeking && video().currentTime > ' + before);
  await click('action("previousFrame")');
  await waitFor('!video().seeking && Math.abs(video().currentTime - ' + before + ') < 0.05');
  await click('action("snapshot")');
  await waitFor('window.snapshot?.bytes > 0');
  assert.deepEqual(await evaluate('[snapshot.type, snapshot.file.endsWith(".png")]'), ['image/png', true]);
  await click('action("back")');
  await waitFor('video().currentTime === 0');
  await click('action("forward")');
  await waitFor('video().currentTime > 0');
  await evaluate('(' + function fakePip() {
    window.pipEvents = [];
    let active = false;
    const root = modal();
    const node = video();
    Object.defineProperty(root, 'pictureInPictureElement', { get: () => active ? node : null });
    Object.defineProperty(document, 'pictureInPictureElement', { get: () => active ? root.host : null });
    node.requestPictureInPicture = async () => { active = true; pipEvents.push('enter'); };
    document.exitPictureInPicture = async () => { active = false; pipEvents.push('exit'); };
    action('pip').disabled = false;
  }.toString() + ')()');
  await click('action("pip")');
  await click('action("pip")');
  await click('action("pip")');
  await key('Escape');
  assert.deepEqual(await evaluate('pipEvents'), ['enter', 'exit', 'enter', 'exit']);
  assert.equal(await evaluate('released.length === 1 && released[0] === clip.ticket'), true);
});

test('built renderer: the sidebar preset drives real galleries and open actions follow advertised capabilities', { timeout: 40000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.fileActions = [];
    const api = window.contextMeterAPI;
    api.listSiblingMedia = async () => ({ ok: false });
    api.readLocalMedia = async ({ path }) => path.endsWith('.tiff')
      ? { ok: true, name: 'chart.tiff', bytes: 1234, kind: 'metadata' }
      : { ok: true, kind: 'image', mime: 'image/svg+xml', base64: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>') };
    api.revealLocalFile = async ({ uri }) => { fileActions.push(['reveal', uri]); return { ok: true }; };
    window.chat = document.createElement('section');
    chat.dataset.testid = 'agent-response';
    chat.style.cssText = 'position:fixed;top:40px;left:16px;z-index:2147483000;padding:6px;background:white;color:black';
    chat.innerHTML = '<p><a href="file:///work/chart.svg">chart</a></p><a id="tiff" href="file:///work/chart.tiff">Open TIFF</a>';
    document.body.append(chat);
    window.gallery = () => chat.querySelector('[data-ag-media-gallery]')?.shadowRoot;
    window.action = id => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot?.querySelector('[data-action="' + id + '"]');
  });
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav") && gallery()');
  await evaluate('document.getElementById("ag-cm-host-settings-nav").click()');
  await waitFor('document.querySelector("#ag-cm-host-settings-page")?.shadowRoot?.getElementById("ag-ns-flat-tab-sidebar")');
  await evaluate('window.settingsRoot=document.querySelector("#ag-cm-host-settings-page").shadowRoot;'
    + 'window.choice=mode=>settingsRoot.querySelector("[data-ag-ns-seg=inlineMediaMode] [data-val="+mode+"]");'
    + 'settingsRoot.getElementById("ag-ns-flat-tab-sidebar").click()');
  await waitFor('choice("off")?.offsetWidth');
  await evaluate('window.originalSave=contextMeterAPI.saveSettings; window.saveFailed=null;'
    + 'contextMeterAPI.saveSettings=()=>new Promise(resolve=>window.saveFailed=()=>resolve({ok:false}))');
  await click('choice("off")');
  await waitFor('!!saveFailed');
  assert.equal(await evaluate('choice("off").disabled && choice("expanded").disabled'), true);
  await evaluate('window.saveFailed();contextMeterAPI.saveSettings=originalSave');
  await waitFor('!choice("off").disabled && !settingsRoot.getElementById("ag-ns-toast").hidden');
  assert.match(await evaluate('settingsRoot.getElementById("ag-ns-toast").textContent'), /未保存/);
  assert.equal(await evaluate('choice("collapsed").getAttribute("aria-checked")==="true" && !!gallery()'), true);
  await click('choice("off")');
  await waitFor('!gallery() && choice("off").getAttribute("aria-checked")==="true"');
  await click('choice("expanded")');
  await waitFor('gallery()?.querySelector("img")?.naturalWidth === 30');
  assert.equal(await evaluate('__testSavedPayloads.some(p=>p.inlineMediaMode==="expanded")'), true);
  await click('document.querySelector("#tiff")');
  await waitFor('action("reveal")?.offsetWidth');
  assert.equal(await evaluate('!!action("open")'), false);
  await click('action("reveal")');
  await key('Escape');
  await evaluate('contextMeterAPI.openLocalFile=async ({path,mode})=>{fileActions.push([mode,path]);return {ok:true}}');
  await click('document.querySelector("#tiff")');
  await waitFor('action("open")?.offsetWidth');
  await click('action("open")');
  await click('action("open_with")');
  await key('Escape');
  assert.deepEqual(await evaluate('fileActions'), ['reveal', 'default', 'open_with'].map(x => [x, 'file:///work/chart.tiff']));

  await evaluate('contextMeterAPI.openLocalFile=async()=>{throw Object.assign(new Error("missing"),{code:"UNSUPPORTED_ROUTE"})}');
  await click('document.querySelector("#tiff")');
  await waitFor('action("open")?.offsetWidth');
  await click('action("open")');
  await key('Escape');
  assert.equal(await evaluate('fileActions.filter(x=>x[0]==="reveal").length'), 2);
  await evaluate('contextMeterAPI.openLocalFile=async()=>({ok:false,code:"ACCESS_DENIED"})');
  await click('document.querySelector("#tiff")');
  await waitFor('action("open")?.offsetWidth');
  await click('action("open")');
  await key('Escape');
  assert.equal(await evaluate('fileActions.length'), 4);
});

test('Chromium: rapid navigation coalesces work and releases late video tickets after a change or close', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, key, click } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<section data-role="assistant"><a id="first" href="file:///work/0.mp4">Open</a></section>';
    const items = Array.from({ length: 12 }, (_, i) => ({ path: 'file:///work/' + i + '.mp4', name: i + '.mp4' }));
    window.pending = [];
    window.released = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: x => x, listSiblings: async () => ({ ok: true, index: 0, items }),
      readMedia: async body => {
        if (body.release) { released.push(body.release); return { ok: true }; }
        return new Promise(resolve => pending.push({ path: body.path, resolve }));
      }
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.finish = i => pending[i].resolve({ ok: true, kind: 'video', ticket: String(i).repeat(64) });
  }.toString() + ')()');
  await click('document.getElementById("first")');
  await waitFor('modal()?.querySelector("[data-progress]")?.textContent === "1 / 12"');
  for (let i = 0; i < 8; i++) await key('ArrowRight');
  assert.equal(await evaluate('modal().querySelector("[data-progress]").textContent'), '9 / 12');
  assert.equal(await evaluate('pending.length'), 2);
  await evaluate('finish(0)');
  await waitFor('pending.length === 3 && released.length === 1');
  assert.equal(await evaluate('pending[2].path'), 'file:///work/8.mp4');
  await evaluate('finish(1)');
  await key('Escape');
  await evaluate('finish(2)');
  await waitFor('released.length === 3');
  assert.equal(await evaluate('new Set(released).size === 3 && !modal()'), true);
  await evaluate('viewer.dispose()');
});

test('Chromium: detached sources clear the preview action and the thumbnail queue is bounded', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<div data-testid="file-preview"><header></header><span data-uri="file:///work/draft.svg"></span></div>'
      + '<div data-role="assistant"><p>' + [1, 2, 3, 4].map(i => '<a href="file:///work/' + i + '.jpg">image</a>').join('') + '</p></div>';
    window.loads = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: x => x, mode: 'expanded',
      readMedia: () => new Promise(resolve => loads.push(resolve))
    });
    window.action = () => document.querySelector('[data-ag-media-preview]');
    window.gallery = () => document.querySelector('[data-ag-media-gallery]')?.shadowRoot;
    viewer.start();
  }.toString() + ')()');
  await waitFor('action() && gallery()?.querySelectorAll("button").length === 4 && loads.length >= 2');
  assert.equal(await evaluate('loads.length'), 2);
  await evaluate('document.querySelector("[data-uri]").remove(); gallery().querySelector("details").open=false;');
  await waitFor('!gallery().querySelector("button")');
  assert.equal(await evaluate('!!action()'), false);
  await evaluate('loads.forEach(resolve => resolve(null))');
  assert.equal(await evaluate('loads.length'), 2);
  await evaluate('document.querySelector("p").replaceChildren()');
  await waitFor('!gallery()');
  await evaluate('viewer.dispose()');
});

test('Chromium: existing file chips, context menus, host colors and floating orb work with the lightbox', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, click, key, waitFor, cdp } = page;
  for (const name of ['context-menu-hub', 'orb-positioning', 'media-lightbox']) {
    await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/' + name + '.js'), 'utf8'));
  }
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<div data-testid="mcp-tool-step"><button id="chip" title="file:///work/demo.png">demo.png</button></div>'
      + '<div data-role="assistant"><a href="https://example.org" data-uri="file:///work/private.png" id="web">web</a>'
      + '<pre><button id="code" title="file:///work/code.png">code</button></pre></div>';
    window.hostClicks = 0;
    window.reads = [];
    window.files = [];
    document.getElementById('web').onclick = ev => { ev.preventDefault(); hostClicks++; };
    window.hub = AGContextMenuHub.createContextMenuHub({
      lang: 'en', fileLinkContextMenuEnabled: true,
      onRevealLocalFile: async uri => { files.push(uri); return { ok: true }; }
    });
    hub.start();
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: key => key, getTheme: () => 'light',
      extractFileTarget: AGContextMenuHub.extractLocalFileTargetFromEvent,
      readMedia: async ({ path }) => { reads.push(path); return { ok: true, kind: 'metadata' }; },
      listSiblings: async () => ({ ok: false }),
      onVisibilityChange: () => hub.closeMenu()
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.orb = () => AGOrbPositioning.detectBlockingHostModal(document);
    window.chip = document.getElementById('chip');
    window.center = () => {
      const r = chip.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
  }.toString() + ')()');
  const point = await evaluate('center()');
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'right', clickCount: 1 });
  }
  await waitFor('hub.isMenuOpen()');
  await click('hub.getMenuHost().shadowRoot.querySelector("[data-testid=ag-cm-reveal-file]")');
  assert.deepEqual(await evaluate('files'), ['file:///work/demo.png']);
  await click('document.getElementById("web")');
  await click('document.getElementById("code")');
  assert.equal(await evaluate('!modal() && reads.length===0 && hostClicks===1'), true);
  await click('chip');
  assert.deepEqual(await evaluate('reads'), ['file:///work/demo.png']);
  assert.equal(await evaluate('orb().reason'), 'attachment-preview');
  assert.equal(await evaluate('modal().host.dataset.theme'), 'light');
  await evaluate('viewer.setTheme("dark"); document.documentElement.style.setProperty("--ag-host-fg","rgb(218, 226, 237)")');
  assert.equal(await evaluate('getComputedStyle(modal().querySelector("dialog")).color'), 'rgb(218, 226, 237)');
  assert.equal(await evaluate('modal().host.dataset.theme'), 'dark');
  await key('Escape');
  assert.equal(await evaluate('!orb().blocked && !modal() && document.activeElement===chip'), true);
  await evaluate('viewer.dispose(); hub.dispose()');
});

test('built renderer: an older host retains native file clicks and toolbars until it advertises media support', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.nativeClicks = 0;
    window.box = document.createElement('section');
    box.dataset.testid = 'agent-response';
    box.style.cssText = 'position:fixed;top:40px;left:16px;z-index:2147483000;padding:6px';
    box.innerHTML = '<p><a id="n" href="file:///work/native.png">file</a></p>'
      + '<div data-testid="file-preview" data-uri="file:///work/native.png"><header></header></div>';
    box.querySelector('a').onclick = ev => { ev.preventDefault(); nativeClicks++; };
    document.body.append(box);
  });
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await waitFor('document.getElementById("ag-cm-host-settings-nav")');
  await click('box.querySelector("a")');
  assert.equal(await evaluate('nativeClicks'), 1);
  assert.equal(await evaluate('!!document.querySelector("[data-ag-media-gallery],[data-ag-media-preview],[data-ag-media-lightbox]")'), false);
  await evaluate('contextMeterAPI.readLocalMedia=async()=>({ok:true,kind:"metadata"});'
    + 'box.querySelector("a").href="file:///work/fresh.png"');
  await waitFor('document.querySelector("[data-ag-media-gallery]")');
  await click('box.querySelector("a")');
  await waitFor('document.querySelector("[data-ag-media-lightbox]")');
  assert.equal(await evaluate('nativeClicks'), 1);
  await key('Escape');
});

test('Windows directory navigation omits hidden, system and reparse entries and treats folder names literally', {
  skip: process.platform !== 'win32'
}, async () => {
  const { dir } = mediaFixture();
  const folder = path.join(dir, 'Space 你好 %PATH% & (test)');
  fs.mkdirSync(folder);
  const file = name => path.join(folder, name);
  const selected = file('图 4 & (test).png');
  fs.writeFileSync(selected, 'a');
  fs.writeFileSync(file('图 2.png'), 'b');
  for (const [name, flag] of [['other.png', '+H'], ['system.jpg', '+S']]) {
    fs.writeFileSync(file(name), 'c');
    require('node:child_process').execFileSync(path.join(process.env.SystemRoot, 'System32', 'attrib.exe'),
      [flag, file(name)], { windowsHide: true });
  }
  const result = await listSiblingMedia(selected);
  assert.deepEqual(result.items.map(x => x.name), ['图 2.png', '图 4 & (test).png']);
  // An explicitly opened hidden file appears only in that result, never in the shared listing.
  const direct = await listSiblingMedia(file('other.png'));
  assert.equal(direct.ok, true);
  assert.deepEqual(direct.items.map(x => x.name), ['other.png', '图 2.png', '图 4 & (test).png']);
  assert.equal(direct.items[direct.index].path, file('other.png'));
  assert.deepEqual((await listSiblingMedia(selected)).items, result.items);
});

test('built renderer: the plugin gate releases the dialog and its observers and mounts one gallery on resume', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    contextMeterAPI.listSiblingMedia = async () => ({ ok: false });
    contextMeterAPI.readLocalMedia = async () => ({ ok: true, kind: 'metadata' });
    window.chat = document.createElement('div');
    chat.dataset.testid = 'agent-response';
    chat.innerHTML = '<p><a href="file:///work/chart.png">chart</a></p>';
    document.body.append(chat);
    window.count = () => chat.querySelectorAll('[data-ag-media-gallery]').length;
  });
  if (!page) return;
  const { evaluate, waitFor } = page;
  await waitFor('window.__AGContextMeter?.getPluginGate?.() && count()===1');
  await evaluate('window.gate=__AGContextMeter.getPluginGate()');
  assert.equal(await evaluate('gate.listModules().some(m=>m.id==="media-lightbox" && m.mounted)'), true);
  assert.equal(await evaluate('chat.querySelector("[data-ag-media-gallery]").dataset.agPluginI18n'), 'true');
  await evaluate('chat.querySelector("[data-ag-media-gallery]").shadowRoot.querySelector("summary").click()');
  await waitFor('!!chat.querySelector("[data-ag-media-gallery]").shadowRoot.querySelector("button")');
  await evaluate('chat.querySelector("[data-ag-media-gallery]").shadowRoot.querySelector("button").click()');
  await waitFor('document.querySelector("[data-ag-media-lightbox]")');
  await evaluate('gate.setEnabled(false)');
  assert.equal(await evaluate('!count() && !document.querySelector("[data-ag-media-lightbox]")'), true);
  await evaluate('chat.querySelector("a").href="file:///work/next.png"');
  assert.equal(await evaluate('count()'), 0);
  await evaluate('gate.setEnabled(true)');
  await waitFor('count()===1');
  assert.equal(await evaluate('gate.listModules().filter(m=>m.id==="media-lightbox"&&m.mounted).length'), 1);
});

test('built renderer: the full session file drawer shares the viewer, reveal and Escape stay independent', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.mediaReads = [];
    window.reveals = [];
    contextMeterAPI.revealLocalFile = async ({ uri }) => {
      reveals.push(uri);
      return { ok: false, errorCode: 'not_found' };
    };
    contextMeterAPI.listSiblingMedia = async () => ({ ok: false });
    contextMeterAPI.readLocalMedia = async ({ path }) => {
      mediaReads.push(path);
      return { ok: true, kind: 'metadata', bytes: 312 };
    };
  });
  if (!page) return;
  const { evaluate, waitFor, key } = page;
  await waitFor('window.__AGContextMeter?.getFullSessionPanelForTest?.()');
  await evaluate('(' + function openDrawer() {
    window.panelRoot = document.getElementById('ag-context-meter').shadowRoot;
    window.panel = __AGContextMeter.getFullSessionPanelForTest();
    window.action = query => panelRoot.querySelector('#fsp-drawer [data-testid="fsp-file-' + query + '"]');
    window.showFile = path => panel.applyAction('file:' + path, { openDrawer: true });
    panel.mount();
    panel.updateData({ route: 'local', timeline: { requests: [], fileActivities: [
      { path: '/a/chart.png', basename: 'chart.png', readCount: 1 },
      { path: '/b/chart.png', basename: 'chart.png', readCount: 2 }
    ] } }, { forceRenderWhenHidden: true });
    panel.setFullscreen('file-radar');
  }.toString() + ')()');
  assert.deepEqual(await evaluate('panel.buildSearchIndex("chart.png", "file").map(x=>x.f)'),
    ['file:/a/chart.png', 'file:/b/chart.png']);
  await evaluate('panel.applyAction(panel.buildSearchIndex("chart.png","file")[1].f,{fromSearch:true,openDrawer:true})');
  await waitFor('!!action("media")');
  assert.equal(await evaluate('!!action("reveal") && !!action("media")'), true);
  await evaluate('action("reveal").click()');
  await waitFor('action("feedback")?.textContent.length>0');
  assert.deepEqual(await evaluate('reveals'), ['/b/chart.png']);
  assert.equal(await evaluate('!!action("codeview")'), false);
  assert.deepEqual(await evaluate('mediaReads'), []);
  await evaluate('action("media").click()');
  await waitFor('document.querySelector("[data-ag-media-lightbox]")?.shadowRoot?.querySelector("[data-fallback]")');
  assert.deepEqual(await evaluate('mediaReads'), ['/b/chart.png']);
  await key('Escape');
  await waitFor('!document.querySelector("[data-ag-media-lightbox]")');
  assert.equal(await evaluate('panel.getState().drawerOpen'), true);
  await evaluate('panel.applyAction(panel.buildSearchIndex("chart.png","file")[0].f,{fromSearch:true,openDrawer:true})');
  assert.equal(await evaluate('action("media").dataset.fspPvPath'), '/a/chart.png');
  await evaluate('showFile("chart.png")');
  assert.equal(await evaluate('!!action("media")'), false);
  assert.equal(await evaluate('panelRoot.querySelectorAll(\'#fsp-drawer [data-fsp-f^="file:"]\').length'), 2);
  await evaluate('showFile("/work/readme.txt")');
  assert.equal(await evaluate('!action("media") && !!action("toggle-preview") && !!action("reveal")'), true);
  await evaluate('showFile("//server/share/private.png")');
  assert.equal(await evaluate('!!action("media")'), false);
  assert.deepEqual(await evaluate('mediaReads'), ['/b/chart.png']);
});

test('Chromium: delayed navigation after a footer click keeps focus and keyboard controls inside the lightbox', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<main data-testid="agent-response"><a href="file:///items/a.svg">local</a></main>';
    const items = ['a.svg', 'b.svg'].map(name => ({ name, path: 'file:///items/' + name }));
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      listSiblings: async () => ({ ok: true, index: 0, items }),
      readMedia: async () => {
        await new Promise(resolve => setTimeout(resolve, 40));
        return { ok: true, kind: 'image', mime: 'image/svg+xml',
          base64: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"/>') };
      }
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.ready = index => modal()?.querySelector('[data-progress]').textContent === index + ' / 2'
      && modal()?.querySelector('img')?.naturalWidth === 120;
  }.toString() + ')()');
  await click('document.querySelector("a")');
  await waitFor('ready(1)');
  await click('modal().querySelector("[data-action=rotate]")');
  assert.match(await evaluate('modal().querySelector("img").style.transform'), /rotate\(90deg\)/);
  await key('ArrowRight');
  await waitFor('ready(2)');
  assert.equal(await evaluate('modal().querySelector("dialog").contains(modal().activeElement)'), true);
  await key('r');
  assert.match(await evaluate('modal().querySelector("img").style.transform'), /rotate\(90deg\)/);
  await key('ArrowLeft');
  await waitFor('ready(1)');
  await key('Escape');
  await waitFor('!modal()');
});

test('Chromium: assistant Markdown file images join their paragraph gallery and keep web images native', { timeout: 30000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, click, waitFor, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    const policy = document.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "img-src data:";
    document.head.append(policy);
    document.body.innerHTML = '<main data-role="assistant"><p>'
      + '<img id="chart" alt="chart" width="72" height="50" src="file:///charts/a.svg">'
      + '<img id="web" alt="web" width="72" height="50" src="https://example.invalid/remote.svg">'
      + '<img src="file://server/share/picture.png"><img src="file:///charts/movie.mp4">'
      + '</p><pre><img src="file:///charts/code.svg"></pre></main>'
      + '<aside><img src="file:///charts/outside.svg"></aside>';
    window.reads = [];
    window.nativeClicks = 0;
    document.getElementById('web').onclick = () => { nativeClicks++; };
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      readMedia: async ({ path }) => {
        reads.push(path);
        return { ok: true, kind: 'image', mime: 'image/svg+xml',
          base64: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"/>') };
      },
      listSiblings: async () => ({ ok: false })
    });
    viewer.start();
    window.gallery = () => document.querySelector('[data-ag-media-gallery]')?.shadowRoot;
    window.dialog = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
  }.toString() + ')()');
  assert.equal(await evaluate('document.querySelectorAll("[data-ag-media-gallery]").length'), 1);
  assert.deepEqual(await evaluate('[gallery().querySelector("details").open,reads.length]'), [false, 0]);
  await evaluate('document.querySelector("p").insertAdjacentHTML("beforeend", \'<a href="file:///charts/a.svg">chart</a>\')');
  await evaluate('viewer.setConfig({mode:"expanded"})');
  await waitFor('gallery()?.querySelector("img")?.naturalWidth === 160');
  assert.equal(await evaluate('gallery().querySelectorAll("button").length'), 1);
  await click('document.getElementById("chart")');
  await waitFor('dialog()?.querySelector("dialog[open] img")?.naturalWidth === 160');
  await key('Escape');
  await waitFor('!dialog()');
  await click('document.getElementById("web")');
  assert.deepEqual(await evaluate('[nativeClicks, !!dialog()]'), [1, false]);
  await evaluate('document.querySelector("p a").remove(); document.getElementById("chart").src = "https://example.invalid/updated.svg"');
  await waitFor('!gallery()');
  await evaluate('document.getElementById("chart").src = "file:///charts/b.svg"');
  await waitFor('gallery()?.querySelector("img")?.naturalWidth === 160');
  assert.deepEqual(await evaluate('Array.from(new Set(reads))'), ['file:///charts/a.svg', 'file:///charts/b.svg']);
  await evaluate('viewer.setConfig({mode:"off"})');
  assert.equal(await evaluate('!!gallery()'), false);
  await evaluate('viewer.dispose()');
});

test('Chromium: language and gallery changes apply together and the lightbox works without folder access', { timeout: 30000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<main data-role="assistant"><p><a href="file:///items/a.svg">A</a></p></main>';
    window.bg = '#182432';
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k, lang: 'en',
      syncThemeTarget: host => {
        host.style.setProperty('--ag-custom-panel-bg', window.bg);
        host.style.setProperty('--ag-host-accent', '#ff9900');
      },
      readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/svg+xml',
        base64: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>') })
    });
    viewer.start();
    window.getGallery = () => document.querySelector('[data-ag-media-gallery]');
    window.lightbox = () => document.querySelector('[data-ag-media-lightbox]');
    viewer.setConfig({ lang: 'ar', mode: 'expanded' });
  }.toString() + ')()');
  assert.equal(await evaluate('getGallery().shadowRoot.querySelector("details").open'), true);
  assert.equal(await evaluate('getGallery().dir'), 'rtl');
  assert.equal(await evaluate('getComputedStyle(getGallery()).getPropertyValue("--ag-host-accent")'), '#ff9900');
  await evaluate('viewer.previewFile("file:///items/a.svg",document.querySelector("a"))');
  await waitFor('lightbox()?.shadowRoot.querySelector("img")?.naturalWidth===80');
  await evaluate('window.modal=lightbox().shadowRoot');
  assert.deepEqual(await evaluate('[lightbox().dir, getComputedStyle(modal.querySelector("nav")).direction,'
    + 'getComputedStyle(modal.querySelector("dialog")).backgroundColor]'), ['rtl', 'ltr', 'rgb(24, 36, 50)']);
  await evaluate('window.bg="#eff0f1"; viewer.setTheme("light")');
  assert.equal(await evaluate('getComputedStyle(modal.querySelector("dialog")).backgroundColor'), 'rgb(239, 240, 241)');
  await key('Escape');
  await waitFor('!lightbox()');
  await evaluate('viewer.setConfig({lang:"en",mode:"off"})');
  assert.equal(await evaluate('!!getGallery()'), false);
  await evaluate('viewer.dispose()');
});

test('Chromium: standalone and nested preview headers offer one local media action and follow file changes', { timeout: 30000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  for (const name of ['context-menu-hub', 'media-lightbox']) {
    await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/' + name + '.js'), 'utf8'));
  }
  await evaluate('(' + function fixture() {
    document.body.innerHTML = '<div data-testid="file-preview-header" data-file-path="/work/photo.png"></div>'
      + '<section data-testid="file-preview"><div data-testid="artifact-preview-header"><span title="file:///work/draft.svg"></span></div></section>'
      + '<div data-testid="preview-header"><a href="https://example.invalid/remote.png">external</a></div>'
      + '<div data-file-preview-header="true"><a href="file:///work/report.md">text</a></div>';
    window.single = document.body.firstElementChild;
    window.nested = document.querySelector("section div");
    window.action = el => el.querySelector("[data-ag-media-preview]");
    window.reads = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: key => key,
      extractPreviewHeaderTarget: AGContextMenuHub.extractPreviewHeaderTarget,
      readMedia: async ({ path }) => { reads.push(path); return { ok: true, kind: 'metadata' }; },
      listSiblings: async () => ({ ok: false })
    });
    viewer.start();
  }.toString() + ')()');
  assert.equal(await evaluate('document.querySelectorAll("[data-ag-media-preview]").length'), 2);
  assert.equal(await evaluate('action(nested).dataset.mediaPath'), 'file:///work/draft.svg');
  assert.deepEqual(await evaluate('reads'), []);
  await click('action(single)');
  await waitFor('reads.length===1');
  assert.deepEqual(await evaluate('reads'), ['/work/photo.png']);
  await key('Escape');
  await evaluate('nested.firstElementChild.title="file:///work/new.jpg";single.dataset.filePath="/work/note.txt"');
  await waitFor('!action(single) && action(nested)?.dataset.mediaPath==="file:///work/new.jpg"');
  assert.equal(await evaluate('document.querySelectorAll("[data-ag-media-preview]").length'), 1);
  await evaluate('viewer.dispose()');
  assert.equal(await evaluate('document.querySelectorAll("[data-ag-media-preview]").length'), 0);
});

test('G8: Windows ancestor NTFS Junction (agDir & .user_uploaded) reads HD media, lists siblings, and reports precise reasons', {
  skip: process.platform !== 'win32'
}, async () => {
  const realRoot = fs.mkdtempSync(path.join(profile.homeDir, 'real-appdata-'));
  const uploadedDir = path.join(realRoot, 'brain', 'sess-1', '.user_uploaded');
  fs.mkdirSync(uploadedDir, { recursive: true });
  const svgA = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>';
  const svgB = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"/>';
  fs.writeFileSync(path.join(uploadedDir, 'media_1797789168466_95867e09.svg'), svgA);
  fs.writeFileSync(path.join(uploadedDir, 'media_1797789300117_ea1f7bd5.svg'), svgB);
  const junctionRoot = path.join(profile.homeDir, 'ag-junction-root');
  fs.symlinkSync(realRoot, junctionRoot, 'junction');
  const viaJunction = path.join(junctionRoot, 'brain', 'sess-1', '.user_uploaded', 'media_1797789168466_95867e09.svg');

  const slice = await readLocalMediaSlice(viaJunction);
  assert.equal(slice.ok, true);
  assert.equal(slice.kind, 'image');
  assert.equal(Buffer.from(slice.base64, 'base64').toString('utf8'), svgA);

  const siblings = await listSiblingMedia(viaJunction);
  assert.equal(siblings.ok, true);
  assert.deepEqual(siblings.items.map(x => x.name), [
    'media_1797789168466_95867e09.svg',
    'media_1797789300117_ea1f7bd5.svg'
  ]);

  assert.equal((await readLocalMediaSlice('\\\\server\\share\\x.png')).reason, 'unc_blocked');
  assert.equal((await readLocalMediaSlice(path.join(uploadedDir, 'missing-shot.png'))).reason, 'file_not_found');
  const bad = path.join(uploadedDir, 'fake.png');
  fs.writeFileSync(bad, 'not a png header');
  const badRes = await readLocalMediaSlice(bad);
  assert.equal(badRes.kind, 'metadata');
  assert.equal(badRes.reason, 'corrupt_or_mismatch');
});

test('G8 Chromium: 3-layer HD attachment resolution, adaptive gallery layouts, video card, filmstrip and showcase template', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    const thumbSrc = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="20"/>');
    const hdSvg = btoa('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240"/>');
    document.body.innerHTML = ''
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="hist-thumb" src="' + thumbSrc + '" alt="media_shot.svg"></div>'
      + '</div></section>'
      + '<main data-role="assistant">'
      + '  <p id="p1"><a href="file:///gal/only.svg">1</a></p>'
      + '  <p id="p2"><a href="file:///gal/a.svg">a</a><a href="file:///gal/b.svg">b</a></p>'
      + '  <p id="p3"><a href="file:///gal/1.svg">1</a><a href="file:///gal/2.svg">2</a><a href="file:///gal/3.svg">3</a></p>'
      + '  <p id="p8">' + [1, 2, 3, 4, 5, 6, 7, 8].map(i => '<a href="file:///gal/e' + i + '.svg">' + i + '</a>').join('') + '</p>'
      + '  <p id="p15">' + Array.from({ length: 15 }, (_, i) => '<a href="file:///gal/g' + (i + 1) + '.svg">' + (i + 1) + '</a>').join('') + '</p>'
      + '  <p id="pvid"><a href="file:///gal/demo.mp4">clip</a></p>'
      + '</main>';
    const histImg = document.getElementById('hist-thumb');
    histImg.__reactFiber$test = {
      memoizedProps: { mediaItem: { uri: 'file:///C:/Users/demo/.gemini/antigravity/brain/c1/.user_uploaded/media_hd.svg' } },
      return: null
    };
    window.hdReads = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k, mode: 'expanded',
      readMedia: async ({ path }) => {
        hdReads.push(path);
        return { ok: true, kind: 'image', mime: 'image/svg+xml', base64: hdSvg, bytes: 128 };
      },
      listSiblings: async ({ path }) => ({
        ok: true, index: 0,
        items: [
          { name: 'media_hd.svg', path },
          { name: 'media_next.svg', path: 'file:///gal/next.svg' }
        ]
      })
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.galFor = id => document.getElementById(id).nextElementSibling?.shadowRoot;
  }.toString() + ')()');

  assert.equal(await evaluate('galFor("p1").querySelector("section").dataset.layout'), 'single');
  assert.equal(await evaluate('galFor("p2").querySelector("section").dataset.layout'), 'pair');
  assert.equal(await evaluate('galFor("p3").querySelector("section").dataset.layout'), 'bento');
  assert.equal(await evaluate('galFor("p8").querySelector("section").dataset.layout'), 'grid');
  assert.equal(await evaluate('galFor("p8").querySelectorAll("button").length'), 8, '8-item gallery must render all 8 cards symmetrically without folding at 6');
  assert.equal(await evaluate('!!galFor("p8").querySelector("[data-expand-more]")'), false);
  assert.equal(await evaluate('galFor("p15").querySelectorAll("button").length'), 12);
  assert.equal(await evaluate('!!galFor("p15").querySelector("[data-expand-more]")'), true);
  await click('galFor("p15").querySelector("[data-expand-more]")');
  assert.equal(await evaluate('galFor("p15").querySelectorAll("button").length'), 15);
  assert.equal(await evaluate('!!galFor("pvid").querySelector(".ag-gal-play-icon")'), true);
  assert.equal(await evaluate('["p1","p2","p3","p8","p15"].every(id => !galFor(id).querySelector("svg"))'), true);

  await click('document.getElementById("hist-thumb")');
  await waitFor('modal()?.querySelector("img")?.naturalWidth === 420');
  assert.equal(await evaluate('modal().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('hdReads.some(p => p.includes("media_hd.svg"))'), true);
  await key('Escape');
  await waitFor('!modal()');

  await evaluate('viewer.openLocalPath("file:///gal/only.svg")');
  await waitFor('modal()?.querySelector("[data-progress]")?.textContent === "1 / 2"');
  assert.equal(await evaluate('modal().querySelectorAll("[data-filmstrip] [data-film-index]").length'), 2);
  await click('modal().querySelector("[data-film-index=\'1\']")');
  await waitFor('modal()?.querySelector("[data-progress]")?.textContent === "2 / 2"');
  await key('Escape');
  await waitFor('!modal()');

  const html = await evaluate('AGMediaLightbox.buildThemedShowcaseHtml({ title: "<script>x</script>", subtitle: "Sub", bodyHtml: "<p>OK</p>" })');
  assert.equal(html.includes('&lt;script&gt;x&lt;/script&gt;'), true);
  assert.equal(html.includes('prefers-color-scheme:dark'), true);
  assert.equal(html.includes('https://'), false);

  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/main.js'), 'utf8');
  assert.equal(mainSrc.includes('extractWorkspaceTreeTargetFromEvent'), false, 'typo export name must not exist');
  assert.match(mainSrc, /extractWorkspaceTreeTarget:[\s\S]{0,120}extractWorkspaceTreeNodeFromEvent/);
  await evaluate('viewer.dispose()');
});

test('Wave 5 (#9 & #6b): 0ms Fiber inlineData HD open, DH src() getter, muted video custom glass bar, and decoupled fileLightboxEnabled passthrough', { timeout: 35000 }, async t => {
  const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');
  const tmpOpts = { ...profile, agDir: fs.mkdtempSync(path.join(profile.homeDir, 'w5-settings-')) };
  assert.equal(getPluginSettings(tmpOpts).fileLightboxEnabled, true);
  savePluginSettings({ fileLightboxEnabled: false, inlineMediaMode: 'expanded' }, tmpOpts);
  const reloaded = getPluginSettings(tmpOpts);
  assert.equal(reloaded.fileLightboxEnabled, false);
  assert.equal(reloaded.inlineMediaMode, 'expanded', 'fileLightboxEnabled must stay decoupled from inlineMediaMode');

  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('(' + function fixture() {
    const thumbSrc = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="24"/>');
    const hdSvg1 = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="960" height="540" fill="#2563eb"/></svg>';
    const hdBytes1 = new TextEncoder().encode(hdSvg1);
    const hdDataUrl2 = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#10b981"/></svg>');
    document.body.innerHTML = ''
      + '<section data-testid="user-message"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="sent-inline" src="' + thumbSrc + '" alt="image"></div>'
      + '</div></section>'
      + '<div data-testid="agent-input-box"><div data-testid="input-attachment"><img id="comp-getter" src="' + thumbSrc + '" alt="attachment"></div></div>'
      + '<main data-role="assistant"><p id="p-link"><a id="a-img" href="file:///demo/pic.png">pic.png</a></p></main>';
    document.getElementById('sent-inline').__reactFiber$w5 = {
      memoizedProps: {
        attachment: {
          name: 'fresh_shot.svg',
          payload: { case: 'inlineData', value: { data: hdBytes1, mimeType: 'image/svg+xml' } }
        }
      },
      return: null
    };
    document.getElementById('comp-getter').__reactFiber$w5 = {
      memoizedProps: { name: 'getter_shot.svg', src: () => hdDataUrl2 },
      return: null
    };
    window.nativeClicks = 0;
    document.getElementById('a-img').addEventListener('click', ev => { ev.preventDefault(); window.nativeClicks++; });
    window.diskReadPaths = [];
    window.viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k, mode: 'expanded', lightboxEnabled: true,
      readMedia: async ({ path }) => { window.diskReadPaths.push(String(path || '')); return { ok: false, reason: 'file_not_found' }; },
      listSiblings: async () => null
    });
    viewer.start();
    window.modal = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
  }.toString() + ')()');

  await click('document.getElementById("sent-inline")');
  await waitFor('modal()?.querySelector("img")?.naturalWidth === 960');
  assert.equal(await evaluate('modal().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.deepEqual(await evaluate('window.diskReadPaths.filter(p => !p.includes("pic.png"))'), [], 'inlineData HD must resolve in-memory in 0ms without disk wait');
  await key('Escape');
  await waitFor('!modal()');

  await click('document.getElementById("comp-getter")');
  await waitFor('modal()?.querySelector("img")?.naturalWidth === 800');
  assert.equal(await evaluate('modal().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!modal()');

  await evaluate('viewer.setConfig({ lightboxEnabled: false })');
  assert.equal(await evaluate('viewer.canPreview("file:///demo/pic.png")'), false);
  await click('document.getElementById("a-img")');
  assert.equal(await evaluate('!modal() && window.nativeClicks === 1'), true, 'lightbox OFF must pass clicks through to native');
  assert.equal(await evaluate('!!document.querySelector("[data-ag-media-gallery]")'), true, 'inline gallery stays independent when lightbox is OFF');
  await evaluate('viewer.dispose()');
});

test('Wave 6 (#10): balanced row partitioning, 1st/2nd-class tiered rows, portrait masonry & non-collapse geometry', async t => {
  const vm = require('node:vm');
  const ctx = { globalThis: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'), ctx);
  const { planGalleryLayout, partitionBalanced } = ctx.globalThis.AGMediaLightbox;
  const statics = n => Array.from({ length: n }, (_, i) => ({ name: `p${i + 1}.png`, mediaKind: 'image' }));
  const toArr = a => Array.from(a);
  const rowLens = plan => Array.from(plan.rows, r => r.length);

  assert.deepEqual(toArr(partitionBalanced(4, 4)), [2, 2]);
  assert.deepEqual(toArr(partitionBalanced(5, 4)), [3, 2]);
  assert.deepEqual(toArr(partitionBalanced(6, 4)), [3, 3]);
  assert.deepEqual(toArr(partitionBalanced(7, 4)), [4, 3]);
  assert.deepEqual(toArr(partitionBalanced(8, 4)), [4, 4]);
  assert.deepEqual(toArr(partitionBalanced(9, 4)), [3, 3, 3]);
  assert.deepEqual(toArr(partitionBalanced(11, 4)), [4, 4, 3]);

  const mixed8 = [
    { name: '01.png', mediaKind: 'image' }, { name: '02.png', mediaKind: 'image' },
    { name: '03.png', mediaKind: 'image' }, { name: '04.png', mediaKind: 'image' },
    { name: '05.gif', mediaKind: 'image' }, { name: '06.mp4', mediaKind: 'video' },
    { name: '07.png', mediaKind: 'image' }, { name: '08.png', mediaKind: 'image' }
  ];
  assert.deepEqual(rowLens(planGalleryLayout(mixed8, 960)), [4, 2, 2]);
  assert.deepEqual(rowLens(planGalleryLayout(mixed8, 520)), [2, 2, 2, 2]);
  assert.deepEqual(rowLens(planGalleryLayout(mixed8, 340)), [2, 2, 1, 1, 2]);

  const p4 = planGalleryLayout(statics(4), 960, [600 / 920, 600 / 1040, 600 / 840, 600 / 980]);
  assert.equal(p4.mode, 'masonry');
  assert.equal(p4.masonryCols, 2);
  assert.equal(planGalleryLayout(statics(4), 576, [600 / 920, 600 / 1040, 600 / 840, 600 / 980]).masonryCols, 2);
  const p5 = planGalleryLayout(statics(5), 760, [0.65, 0.58, 0.71, 0.61, 0.66]);
  assert.equal(p5.mode, 'masonry');
  assert.equal(p5.masonryCols, 3);
  assert.equal(planGalleryLayout(statics(5), 480, [0.65, 0.58, 0.71, 0.61, 0.66]).masonryCols, 2);
  const portraitPlan = planGalleryLayout(statics(6), 960, [0.56, 0.62, 0.5, 0.7, 0.6, 0.65]);
  assert.equal(portraitPlan.mode, 'masonry');
  assert.equal(portraitPlan.masonryCols, 3);
  assert.equal(planGalleryLayout(statics(6), 540, [0.56, 0.62, 0.5, 0.7, 0.6, 0.65]).masonryCols, 3);
  assert.equal(planGalleryLayout(statics(6), 440, [0.56, 0.62, 0.5, 0.7, 0.6, 0.65]).masonryCols, 2);
  assert.equal(planGalleryLayout(statics(8), 960, [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6]).masonryCols, 4);
  assert.equal(planGalleryLayout(statics(8), 720, [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6]).masonryCols, 3);
  const { assignMasonryColumns } = ctx.globalThis.AGMediaLightbox;
  const alloc4 = assignMasonryColumns(4, [600 / 920, 600 / 1040, 600 / 840, 600 / 980], 2, 355);
  assert.equal(alloc4.columns.length, 2);
  assert.equal(alloc4.columns[0].length, 2);
  assert.equal(alloc4.columns[1].length, 2);
  const alloc5 = assignMasonryColumns(5, [600 / 920, 600 / 1040, 600 / 840, 600 / 980, 600 / 900], 3, 233);
  assert.equal(alloc5.columns.length, 3);
  assert.ok(alloc5.columns.every(col => col.length >= 1), 'no empty masonry columns');

  const widePair = planGalleryLayout(statics(2), 960, [3.2, 1.5]);
  assert.equal(widePair.stacked, true);
  assert.deepEqual(rowLens(widePair), [1, 1]);

  const mixedOri = planGalleryLayout(statics(6), 960, [1.78, 0.58, 1.6, 0.62, 1.5, 0.6]);
  assert.equal(mixedOri.mode, 'grid');
  assert.deepEqual(rowLens(mixedOri), [3, 3]);
  assert.deepEqual(Array.from(mixedOri.rows[0], c => c.index), [0, 2, 4]);
  assert.deepEqual(Array.from(mixedOri.rows[1], c => c.index), [1, 3, 5]);
});

test('Host 4-tier conversationWidth config (narrow/default/wide/full), sidebar resize & #350 8-theme WCAG lightbox/gallery contrast in real Chromium', { timeout: 60000 }, async t => {
  const localApi = require('../lib/local-api');
  const vm = require('node:vm');

  assert.equal(localApi.normalizeHostConversationWidthValue('CONVERSATION_WIDTH_NARROW'), 'narrow');
  assert.equal(localApi.normalizeHostConversationWidthValue('CONVERSATION_WIDTH_DEFAULT'), 'default');
  assert.equal(localApi.normalizeHostConversationWidthValue('CONVERSATION_WIDTH_WIDE'), 'wide');
  assert.equal(localApi.normalizeHostConversationWidthValue('CONVERSATION_WIDTH_FULL'), 'full');
  assert.equal(localApi.normalizeHostConversationWidthValue(2), 'narrow');
  assert.equal(localApi.normalizeHostConversationWidthValue(1), 'default');
  assert.equal(localApi.normalizeHostConversationWidthValue(3), 'wide');
  assert.equal(localApi.normalizeHostConversationWidthValue(4), 'full');

  const tmpCfgDir = fs.mkdtempSync(path.join(profile.homeDir, 'host-width-cfg-'));
  const tmpCfgPath = path.join(tmpCfgDir, 'config.json');
  fs.writeFileSync(tmpCfgPath, JSON.stringify({
    userSettings: { themeMode: 'THEME_MODE_DARK', conversationWidth: 'CONVERSATION_WIDTH_WIDE' }
  }), 'utf8');
  const snap = localApi.readHostThemeConfig({ configPath: tmpCfgPath, pluginsDir: path.join(tmpCfgDir, 'plugins') });
  assert.equal(snap.ok, true);
  assert.equal(snap.conversationWidth, 'wide');
  assert.equal(snap.rawConversationWidth, 'CONVERSATION_WIDTH_WIDE');
  assert.equal(snap.hasExplicitConversationWidth, true);
  const meterMainSrc = fs.readFileSync(path.join(__dirname, '../lib/meter-main.js'), 'utf8');
  assert.match(meterMainSrc, /broadcastHostThemeConfigToOpenWindows[\s\S]{0,600}conversationWidth:\s*cfg\.conversationWidth/);

  const colorsSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/colors.js'), 'utf8');
  function computeReal350Palette(themeSpec) {
    const styleProps = new Map();
    const rootStyleProps = new Map();
    const attrs = new Map();
    const makeStyle = map => ({
      setProperty: (k, v) => map.set(k, String(v)),
      removeProperty: k => map.delete(k),
      getPropertyValue: k => map.get(k) || ''
    });
    const host = {
      style: makeStyle(styleProps),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: k => attrs.delete(k)
    };
    const isLight = themeSpec.mode === 'light';
    const docEl = {
      style: makeStyle(rootStyleProps),
      getAttribute: k => (k === 'data-theme' ? themeSpec.mode : null),
      classList: { contains: cls => cls === themeSpec.mode }
    };
    const bodyEl = { style: makeStyle(new Map()), getAttribute: () => null, classList: { contains: () => false } };
    const sb = {
      host,
      state: { disposed: false },
      activeDisposers: new Set(),
      el: () => null,
      t: k => k,
      console,
      Math, Date, Map, Set, Number, String, Array, Object, Boolean, RegExp, JSON, Promise,
      setTimeout: () => 0,
      clearTimeout: () => {},
      CustomEvent,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      document: {
        documentElement: docEl, body: bodyEl, head: null,
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        createElement: () => ({ style: makeStyle(new Map()), setAttribute: () => {}, remove: () => {} }),
        addEventListener: () => {}, removeEventListener: () => {}
      },
      window: {
        getComputedStyle: () => ({ backgroundColor: '', color: '', getPropertyValue: () => '' }),
        matchMedia: () => ({ matches: !isLight, addEventListener: () => {}, removeEventListener: () => {} }),
        addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {},
        contextMeterAPI: {}
      },
      globalThis: {}
    };
    sb.window.document = sb.document;
    sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(colorsSrc, sb);
    const seeds = {
      background: themeSpec.bg,
      foregroundOverride: themeSpec.fg,
      primary: themeSpec.accent,
      primaryForegroundOverride: themeSpec.onAccent || null
    };
    sb.applyHostThemeConfigSnapshot({
      ok: true,
      mode: themeSpec.mode,
      conversationWidth: 'wide',
      accentDark: isLight ? null : themeSpec.accent,
      accentLight: isLight ? themeSpec.accent : null,
      seedsDark: isLight ? null : seeds,
      seedsLight: isLight ? seeds : null
    });
    sb.syncHostThemeSurfaceCssVars(isLight);
    sb.syncHostAccentCssVar({ force: true });
    const vars = {};
    for (const [k, v] of styleProps.entries()) vars[k] = v;
    return {
      name: themeSpec.name,
      mode: themeSpec.mode,
      tone: attrs.get('data-panel-tone') || (isLight ? 'light' : 'dark'),
      vars
    };
  }

  const THEMES = [
    { name: 'Official Dark', mode: 'dark', bg: '#181818', fg: '#e8eaed', accent: '#509afa' },
    { name: 'Official Light', mode: 'light', bg: '#ffffff', fg: '#181d25', accent: '#2563eb' },
    { name: 'Nord (Official)', mode: 'dark', bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0', onAccent: '#2e3440' },
    { name: 'Dracula (External)', mode: 'dark', bg: '#282a36', fg: '#f8f8f2', accent: '#bd93f9' },
    { name: 'Catppuccin Latte (External)', mode: 'light', bg: '#eff1f5', fg: '#4c4f69', accent: '#1e66f5' },
    { name: 'Haze Mid-Slate (External)', mode: 'dark', bg: '#3b4252', fg: '#eceff4', accent: '#81a1c1' },
    { name: 'Solarized Light (External)', mode: 'light', bg: '#fdf6e3', fg: '#586e75', accent: '#268bd2' },
    { name: 'Bright-Yellow Accent (External)', mode: 'dark', bg: '#161922', fg: '#eef2ff', accent: '#facc15' },
    { name: 'Cross-Polarity LightHost+DarkPanel', mode: 'light', bg: '#1e222a', fg: '#e5e9f0', accent: '#88c0d0', forceTone: 'dark' }
  ];
  const computedPalettes = THEMES.map(spec => {
    const pal = computeReal350Palette(spec.forceTone === 'dark' ? { ...spec, mode: 'dark' } : spec);
    if (spec.forceTone) {
      pal.mode = spec.mode;
      pal.tone = spec.forceTone;
    }
    return pal;
  });

  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, { width: 1440, height: 920 });
  if (!page) return;
  const { evaluate, waitFor, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));

  const widthReport = await evaluate(`(async () => {
    const styleEl = document.createElement('style');
    styleEl.id = 'host-width-style';
    document.head.append(styleEl);
    const makeSvg = (w, h, color, label) => btoa('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="' + w + '" height="' + h + '" fill="' + color + '"/><text x="12" y="28" fill="#fff" font-size="16">' + label + '</text></svg>');
    const svgs = {
      land: makeSvg(640, 360, '#2563eb', 'LAND'),
      port: makeSvg(360, 620, '#0ea5e9', 'PORT'),
      gif: makeSvg(480, 270, '#f59e0b', 'GIF')
    };
    document.body.style.margin = '0';
    document.body.innerHTML =
      '<div id="conv-view" data-testid="conversation-view" style="width:1360px;margin:0 auto;display:flex;justify-content:center">' +
      '  <div id="conv-col" data-testid="agent-response" style="width:100%;max-width:max(30vw, var(--max-conversation-width, 48rem));box-sizing:border-box;padding:0 24px">' +
      '    <div data-markdown-root>' +
      '      <p id="p-static8">' + Array.from({ length: 8 }, (_, i) => '<a href="file:///w/s' + (i + 1) + '.svg">s' + (i + 1) + '</a>').join('') + '</p>' +
      '      <p id="p-mixed8">' +
      '        <a href="file:///w/m1.svg">1</a><a href="file:///w/m2.svg">2</a><a href="file:///w/m3.svg">3</a><a href="file:///w/m4.svg">4</a>' +
      '        <a href="file:///w/m5.gif">5</a><a href="file:///w/m6.mp4">6</a>' +
      '        <a href="file:///w/m7.svg">7</a><a href="file:///w/m8.svg">8</a>' +
      '      </p>' +
      '      <p id="p-ori6">' +
      '        <a href="file:///w/ol1.svg">l1</a><a href="file:///w/op1.svg">p1</a><a href="file:///w/ol2.svg">l2</a>' +
      '        <a href="file:///w/op2.svg">p2</a><a href="file:///w/ol3.svg">l3</a><a href="file:///w/op3.svg">p3</a>' +
      '      </p>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    let currentPreset = 'default';
    window.__themeBridge = { mode: 'dark', tone: 'dark', vars: {} };
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      mode: 'expanded',
      lightboxEnabled: true,
      getConversationWidth: () => currentPreset,
      getAccent: () => window.__themeBridge.vars['--ag-host-accent'] || '',
      getTheme: () => window.__themeBridge.mode,
      syncThemeTarget: node => {
        node.dataset.theme = window.__themeBridge.mode;
        if (window.__themeBridge.tone) node.dataset.panelTone = window.__themeBridge.tone;
        for (const [k, v] of Object.entries(window.__themeBridge.vars)) node.style.setProperty(k, v);
      },
      readMedia: async ({ path }) => {
        if (path.endsWith('.mp4')) return { ok: false, kind: 'metadata', reason: 'test_video_placeholder' };
        const key = path.includes('/op') ? 'port' : (path.endsWith('.gif') ? 'gif' : 'land');
        return { ok: true, kind: 'image', mime: 'image/svg+xml', base64: svgs[key], bytes: 180 };
      },
      listSiblings: async ({ path }) => ({
        ok: true, index: 0,
        items: [{ name: 'sample_hd.svg', path }, { name: 'sibling_2.svg', path: 'file:///w/s2.svg' }]
      })
    });
    window.__testViewer = viewer;
    viewer.start();

    const waitFrames = async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40))));
    };
    await waitFrames();
    await new Promise(r => setTimeout(r, 120));

    const inspectTier = async (preset, cssVal, convPaneWidth = 1360) => {
      currentPreset = preset;
      document.getElementById('conv-view').style.width = convPaneWidth + 'px';
      styleEl.textContent = ':root { --max-conversation-width: ' + cssVal + '; }';
      viewer.setConfig({ conversationWidth: preset });
      window.dispatchEvent(new Event('resize'));
      await waitFrames();
      const s8 = document.getElementById('p-static8').nextElementSibling.shadowRoot;
      const m8 = document.getElementById('p-mixed8').nextElementSibling.shadowRoot;
      const o6 = document.getElementById('p-ori6').nextElementSibling.shadowRoot;
      const rowColsOf = sr => Array.from(sr.querySelectorAll('button.ag-gal-card')).map(b => Number(b.dataset.rowCols));
      const ordersOf = sr => Array.from(sr.querySelectorAll('button.ag-gal-card')).map(b => Number(b.style.order));
      const anyCrop = sr => Array.from(sr.querySelectorAll('.ag-gal-media-box')).some(box => {
        const img = box.querySelector('img');
        if (!img) return false;
        const br = box.getBoundingClientRect();
        const ir = img.getBoundingClientRect();
        return ir.width > br.width + 1.5 || ir.height > br.height + 1.5;
      });
      return {
        preset,
        tierAttr: s8.querySelector('section').dataset.widthTier,
        measuredW: Number(s8.querySelector('section').dataset.measuredWidth),
        s8Count: s8.querySelectorAll('button.ag-gal-card').length,
        s8HasMore: !!s8.querySelector('[data-expand-more]'),
        s8Cols: rowColsOf(s8),
        m8Cols: rowColsOf(m8),
        o6Orders: ordersOf(o6),
        o6Cols: rowColsOf(o6),
        anyCrop: anyCrop(s8) || anyCrop(m8) || anyCrop(o6)
      };
    };

    const narrow = await inspectTier('narrow', '40rem', 1360);
    const defTier = await inspectTier('default', '48rem', 1360);
    const wide = await inspectTier('wide', '60rem', 1360);
    const full = await inspectTier('full', '100%', 1360);
    const sidebarSqueezed = await inspectTier('full', '100%', 440);
    return { narrow, defTier, wide, full, sidebarSqueezed };
  })()`);

  assert.equal(widthReport.narrow.tierAttr, 'narrow');
  assert.equal(widthReport.narrow.s8Count, 8);
  assert.equal(widthReport.narrow.s8HasMore, false);
  assert.deepEqual(widthReport.narrow.s8Cols, [3, 3, 3, 3, 3, 3, 2, 2]);
  assert.equal(widthReport.narrow.anyCrop, false);

  assert.equal(widthReport.defTier.tierAttr, 'default');
  assert.deepEqual(widthReport.defTier.s8Cols, [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(widthReport.defTier.m8Cols, [4, 4, 4, 4, 2, 2, 2, 2]);
  assert.equal(widthReport.defTier.anyCrop, false);

  assert.equal(widthReport.wide.tierAttr, 'wide');
  assert.deepEqual(widthReport.wide.s8Cols, [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(widthReport.wide.m8Cols, [4, 4, 4, 4, 2, 2, 2, 2]);
  assert.deepEqual(widthReport.wide.o6Orders, [0, 3, 1, 4, 2, 5], 'mixed landscape/portrait static cards must reorder via CSS order into homogeneous rows');
  assert.equal(widthReport.wide.anyCrop, false);

  assert.equal(widthReport.full.tierAttr, 'full');
  assert.equal(widthReport.full.measuredW > widthReport.wide.measuredW, true);
  assert.deepEqual(widthReport.full.s8Cols, [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.deepEqual(widthReport.full.m8Cols, [4, 4, 4, 4, 2, 2, 2, 2]);
  assert.equal(widthReport.full.anyCrop, false);

  assert.deepEqual(widthReport.sidebarSqueezed.s8Cols, [2, 2, 2, 2, 2, 2, 2, 2]);
  assert.equal(widthReport.sidebarSqueezed.anyCrop, false);

  const themeAudit = await evaluate(`(async (palettes) => {
    function parseRgba(str) {
      const s = String(str || '').trim();
      const m = s.match(/rgba?\\((\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?)(?:,\\s*(\\d+(?:\\.\\d+)?))?\\)/);
      if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
      const ms = s.match(/color\\(srgb\\s+([0-9.eE+-]+)\\s+([0-9.eE+-]+)\\s+([0-9.eE+-]+)(?:\\s*\\/\\s*([0-9.eE+-]+))?\\)/);
      if (ms) {
        return {
          r: Math.max(0, Math.min(255, Math.round(parseFloat(ms[1]) * 255))),
          g: Math.max(0, Math.min(255, Math.round(parseFloat(ms[2]) * 255))),
          b: Math.max(0, Math.min(255, Math.round(parseFloat(ms[3]) * 255))),
          a: ms[4] == null ? 1 : Math.max(0, Math.min(1, parseFloat(ms[4])))
        };
      }
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    function composite(fg, bg) {
      const a = fg.a;
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1
      };
    }
    function relLum(c) {
      const ch = [c.r, c.g, c.b].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }
    function cr(a, b) {
      const l1 = relLum(a), l2 = relLum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    const viewer = window.__testViewer;
    viewer.openLocalPath('file:///w/s1.svg');
    await new Promise(r => setTimeout(r, 80));
    const results = [];
    for (const pal of palettes) {
      window.__themeBridge = pal;
      viewer.setTheme(pal.mode);
      await new Promise(r => setTimeout(r, 220));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      const lbHost = document.querySelector('[data-ag-media-lightbox]');
      const lbSr = lbHost.shadowRoot;
      const dlg = lbSr.querySelector('dialog');
      const dlgBg = parseRgba(getComputedStyle(dlg).backgroundColor) || { r: 24, g: 24, b: 24, a: 1 };
      const header = lbSr.querySelector('header');
      const headerBg = composite(parseRgba(getComputedStyle(header).backgroundColor), dlgBg);
      const titleFg = parseRgba(getComputedStyle(lbSr.querySelector('header strong')).color);
      const infoFg = parseRgba(getComputedStyle(lbSr.querySelector('.info')).color);
      const activeFilm = lbSr.querySelector('.ag-fs-item[aria-current="true"]');
      const activeFilmBg = composite(parseRgba(getComputedStyle(activeFilm).backgroundColor), headerBg);
      const activeFilmFg = parseRgba(getComputedStyle(activeFilm).color);
      const rateBtn = lbSr.querySelector('.ag-lb-rate-btn');
      const rateBtnRawBg = parseRgba(getComputedStyle(rateBtn).backgroundColor);
      const rateBg = composite(rateBtnRawBg, headerBg);
      const rateFg = parseRgba(getComputedStyle(rateBtn).color);
      const rateOptActive = lbSr.querySelector('.ag-lb-rate-opt[aria-checked="true"]');
      const rateMenuBg = composite(parseRgba(getComputedStyle(lbSr.querySelector('.ag-lb-rate-menu')).backgroundColor), dlgBg);
      const rateOptBg = composite(parseRgba(getComputedStyle(rateOptActive).backgroundColor), rateMenuBg);
      const rateOptFg = parseRgba(getComputedStyle(rateOptActive).color);
      const dlgColorScheme = getComputedStyle(lbHost).colorScheme;

      const galHost = document.getElementById('p-static8').nextElementSibling;
      const galSr = galHost.shadowRoot;
      const galCard = galSr.querySelector('.ag-gal-card');
      const galMeta = galSr.querySelector('.ag-gal-meta');
      const galCardBg = composite(parseRgba(getComputedStyle(galCard).backgroundColor), dlgBg);
      const galMetaBg = composite(parseRgba(getComputedStyle(galMeta).backgroundColor), galCardBg);
      const galTitleFg = parseRgba(getComputedStyle(galMeta.querySelector('bdi')).color);

      results.push({
        name: pal.name,
        mode: pal.mode,
        tone: pal.tone,
        dlgColorScheme,
        rateBtnHasOpaqueSurface: rateBtnRawBg.a > 0.5,
        lbHasPopoverToken: Boolean(lbHost.style.getPropertyValue('--ag-panel-popover-bg')),
        galHasSurfaceToken: Boolean(galHost.style.getPropertyValue('--ag-panel-surface')),
        galSyncNotSkipped: Boolean(galHost.style.getPropertyValue('--ag-host-control-border')),
        titleCr: Number(cr(titleFg, headerBg).toFixed(2)),
        infoCr: Number(cr(infoFg, headerBg).toFixed(2)),
        activeFilmCr: Number(cr(activeFilmFg, activeFilmBg).toFixed(2)),
        rateBtnCr: Number(cr(rateFg, rateBg).toFixed(2)),
        rateActiveOptCr: Number(cr(rateOptFg, rateOptBg).toFixed(2)),
        galTitleCr: Number(cr(galTitleFg, galMetaBg).toFixed(2))
      });
    }
    return results;
  })(${JSON.stringify(computedPalettes)})`);

  for (const r of themeAudit) {
    assert.equal(r.lbHasPopoverToken, true, `${r.name}: lightbox host must receive #350 --ag-panel-popover-bg`);
    assert.equal(r.galHasSurfaceToken, true, `${r.name}: gallery host must receive #350 --ag-panel-surface`);
    assert.equal(r.galSyncNotSkipped, true, `${r.name}: syncGalleryTheme must NOT skip syncThemeTarget when getAccent is passed`);
    assert.equal(r.rateBtnHasOpaqueSurface, true, `${r.name}: .ag-lb-rate-btn must retain --media-row surface instead of being clobbered to transparent`);
    if (r.tone === 'dark') {
      assert.equal(r.dlgColorScheme, 'dark', `${r.name}: dark data-panel-tone must keep dark color-scheme even under light host theme`);
    }
    assert.ok(r.titleCr >= 4.5, `${r.name}: lightbox title contrast ${r.titleCr} must be >= 4.5:1`);
    assert.ok(r.infoCr >= 3.5, `${r.name}: lightbox muted info contrast ${r.infoCr} must be >= 3.5:1`);
    assert.ok(r.activeFilmCr >= 4.5, `${r.name}: active filmstrip pill contrast ${r.activeFilmCr} must be >= 4.5:1`);
    assert.ok(r.rateBtnCr >= 4.5, `${r.name}: speed button contrast ${r.rateBtnCr} must be >= 4.5:1`);
    assert.ok(r.rateActiveOptCr >= 4.5, `${r.name}: active speed option contrast ${r.rateActiveOptCr} must be >= 4.5:1`);
    assert.ok(r.galTitleCr >= 4.5, `${r.name}: gallery card title contrast ${r.galTitleCr} must be >= 4.5:1`);
  }

  const survivorResizeOk = await evaluate(`(async () => {
    document.getElementById('p-ori6').remove();
    await new Promise(r => setTimeout(r, 80));
    document.getElementById('conv-view').style.width = '1120px';
    document.getElementById('host-width-style').textContent = ':root { --max-conversation-width: 100%; }';
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 80))));
    const s8 = document.getElementById('p-static8').nextElementSibling.shadowRoot;
    const cols = Array.from(s8.querySelectorAll('button.ag-gal-card')).map(b => Number(b.dataset.rowCols));
    return { cols, measuredW: Number(s8.querySelector('section').dataset.measuredWidth) };
  })()`);
  assert.deepEqual(survivorResizeOk.cols, [4, 4, 4, 4, 4, 4, 4, 4], 'surviving gallery must still track shared conversation-view resize after sibling gallery disposal');
  assert.ok(survivorResizeOk.measuredW > 900);

  await key('Escape');
  await waitFor('!document.querySelector("[data-ag-media-lightbox]")');
  await evaluate('window.__testViewer.dispose()');
});

test('Review regression: rotated pan bounds swap dimensions, zoom-out re-clamps pan, and maxBytes<=0 is clamped safely', async () => {
  const { put } = mediaFixture();
  const svgFile = put('bounds.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="400"/>');
  const clampedRes = await readLocalMediaSlice(svgFile, { maxBytes: 0 });
  assert.equal(clampedRes.reason, 'image_too_large');
  const negRes = await readLocalMediaSlice(svgFile, { maxBytes: -10 });
  assert.equal(negRes.reason, 'image_too_large');

  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8');
  assert.match(src, /const rotated = Math\.abs\((?:angle|curAngle) % 180\) === 90;/);
  assert.match(src, /capturedByFile\.delete\(evicted\.file\)/);
  assert.match(src, /capturedByFile\.delete\(rec\.file\)/);
  assert.match(src, /MAX_THUMB_CACHE_BYTES/);
  assert.match(src, /scheduleLiveMaxConvWidthCheck/);
});

test('Review regression 2: video ticket rejects ancestor junction redirect (410) & Chromium rotated 90deg pan/zoom-out clamp + >24 captureFile eviction protects activeSrc', { timeout: 35000 }, async t => {
  const os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-vid-junc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetA = path.join(root, 'target-a');
  const targetB = path.join(root, 'target-b');
  fs.mkdirSync(path.join(targetA, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(targetB, 'sub'), { recursive: true });
  const mp4Bytes = Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom', 'latin1');
  fs.writeFileSync(path.join(targetA, 'sub', 'clip.mp4'), mp4Bytes);
  fs.writeFileSync(path.join(targetB, 'sub', 'clip.mp4'), mp4Bytes);
  const linkDir = path.join(root, 'mount');
  fs.symlinkSync(targetA, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
  const origin = 'http://127.0.0.1:4499';
  const viaLink = path.join(linkDir, 'sub', 'clip.mp4');
  const vid = await readLocalMediaSlice(viaLink, { origin });
  if (vid.ok && vid.kind === 'video') {
    t.after(() => releaseMediaTicket(vid.ticket));
    const okRes = await fetch(vid.url, { headers: { Origin: origin } });
    assert.equal(okRes.status, 200);
    await okRes.arrayBuffer();
    fs.rmSync(linkDir, { recursive: true, force: true });
    fs.symlinkSync(targetB, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    const redirectedRes = await fetch(vid.url, { headers: { Origin: origin } });
    assert.equal(redirectedRes.status, 410, 'retargeted ancestor junction must invalidate video ticket with 410');
    await redirectedRes.arrayBuffer();
  }

  const { openTestBrowser } = require('./isolated-browser');
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, key } = page;
  await evaluate(source);
  const result = await evaluate(`(async () => {
    // Tall portrait SVG (160x640 -> aspect 1:4) so rotated 90deg has much larger horizontal pan bound than unrotated
    const svgB64 = btoa('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="640"><rect width="160" height="640" fill="#2563eb"/></svg>');
    const portraitSrc = 'data:image/svg+xml;base64,' + svgB64;
    const revoked = [];
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u) => { revoked.push(u); return origRevoke(u); };

    document.body.innerHTML = '<div data-testid="agent-input-box"><input id="up" type="file" multiple><img id="up-img" alt="f0.png"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      readMedia: async () => ({ ok: true, kind: 'image', mime: 'image/svg+xml', base64: svgB64, bytes: 120 })
    });
    viewer.start();

    // Open tall portrait in lightbox
    viewer.openLocalPath('/tmp/tall-portrait.svg');
    await new Promise(r => setTimeout(r, 80));
    const sr = document.querySelector('[data-ag-media-lightbox]').shadowRoot;
    const stage = sr.querySelector('[data-stage]');
    const img = sr.querySelector('img');
    const cw = img.clientWidth;
    const ch = img.clientHeight;
    const stageW = stage.clientWidth;

    // Rotate 90deg and zoom to ~3.05x (5x zoomIn = 1.25^5 = 3.0517)
    sr.querySelector('[data-action="rotate"]').click();
    for (let i = 0; i < 5; i++) sr.querySelector('[data-action="zoomIn"]').click();

    // Synthetic pointer drag far to the right (+5000px) -> must clamp to (ch * scale) / 2, NOT (cw * scale) / 2
    img.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100, pointerId: 1 }));
    stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: 5100, clientY: 100, pointerId: 1 }));
    stage.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: 5100, clientY: 100, pointerId: 1 }));
    const afterDragTransform = img.style.transform;
    const xAfterDrag = Number((afterDragTransform.match(/translate\\(([-\\d.]+)px/) || [])[1] || 0);

    // Moving mouse AFTER pointerup MUST NOT cause sticky drag
    stage.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: 200, clientY: 200, pointerId: 1 }));
    const xAfterMoveNoDrag = Number((img.style.transform.match(/translate\\(([-\\d.]+)px/) || [])[1] || 0);

    // Zoom out 3 steps -> x MUST shrink to match smaller scale bound
    for (let i = 0; i < 3; i++) sr.querySelector('[data-action="zoomOut"]').click();
    const xAfterZoomOut = Number((img.style.transform.match(/translate\\(([-\\d.]+)px/) || [])[1] || 0);

    // Test >24 captured upload files while file #0 is currently displayed as activeSrc in lightbox
    const makePngFile = (name) => new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])], name, { type: 'image/png' });
    const files = Array.from({ length: 28 }, (_, i) => makePngFile('f' + i + '.png'));
    const dt0 = new DataTransfer();
    dt0.items.add(files[0]);
    const inp = document.getElementById('up');
    inp.files = dt0.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    // Click upload thumbnail to open f0.png's captured blob URL in the lightbox
    const upImg = document.getElementById('up-img');
    upImg.src = portraitSrc;
    await new Promise(r => setTimeout(r, 30));
    sr.querySelector('[data-action="close"]').click();
    await new Promise(r => setTimeout(r, 30));
    // Re-capture remaining 27 files in batches of 9 (exceeds MAX_CAPTURED_FILES=24) while checking revocation count
    for (let b = 1; b < 28; b += 9) {
      const dt = new DataTransfer();
      for (let j = b; j < Math.min(28, b + 9); j++) dt.items.add(files[j]);
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const revokedCount = revoked.length;
    viewer.dispose();
    URL.revokeObjectURL = origRevoke;
    return { cw, ch, stageW, xAfterDrag, xAfterMoveNoDrag, xAfterZoomOut, revokedCount };
  })()`);

  assert.ok(result.ch > result.cw * 2, `expected tall portrait (ch=${result.ch} > 2*cw=${result.cw})`);
  const scale3 = Math.pow(1.25, 5);
  const expectedRotatedMaxX = Math.max(0, (result.ch * scale3 - result.stageW) / 2);
  const unrotatedMaxX = Math.max(0, (result.cw * scale3 - result.stageW) / 2);
  assert.ok(result.xAfterDrag > unrotatedMaxX + 20, `rotated pan x=${result.xAfterDrag} must exceed unrotated bound ${unrotatedMaxX}`);
  assert.ok(Math.abs(result.xAfterDrag - expectedRotatedMaxX) < 2, `rotated pan x=${result.xAfterDrag} must clamp near ${expectedRotatedMaxX}`);
  assert.equal(result.xAfterMoveNoDrag, result.xAfterDrag, 'pointerup must clear drag and prevent sticky drag');
  assert.ok(result.xAfterZoomOut < result.xAfterDrag - 50, `zoom-out must re-clamp pan (${result.xAfterZoomOut} < ${result.xAfterDrag})`);
  assert.ok(result.revokedCount >= 4, `expected evicted blob URLs to be revoked (got ${result.revokedCount})`);
});

test('listSiblingMedia caches unchanged directory scans (one opendir call, no shell) and invalidates on folder mtime change', async () => {
  const { dir } = mediaFixture();
  const folder = path.join(dir, 'cache-check');
  fs.mkdirSync(folder);
  const f1 = path.join(folder, '01.png');
  const f2 = path.join(folder, '02.png');
  const f3 = path.join(folder, '03.png');
  fs.writeFileSync(f1, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
  fs.writeFileSync(f2, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
  fs.writeFileSync(f3, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));

  const cp = require('node:child_process');
  const origSpawn = cp.spawn;
  const origOpendir = fs.promises.opendir;
  let scanInvocations = 0;
  let spawnCount = 0;
  cp.spawn = function wrappedSpawn(...args) {
    spawnCount += 1;
    return origSpawn.apply(cp, args);
  };
  fs.promises.opendir = function wrappedOpendir(...args) {
    scanInvocations += 1;
    return origOpendir.apply(fs.promises, args);
  };
  try {
    const r1 = await listSiblingMedia(f1);
    assert.equal(r1.ok, true);
    assert.deepEqual(r1.items.map(x => x.name), ['01.png', '02.png', '03.png']);
    assert.equal(scanInvocations, 1, 'initial scan should invoke OS directory listing once');

    const r2 = await listSiblingMedia(f2);
    assert.equal(r2.ok, true);
    assert.equal(r2.index, 1);
    assert.deepEqual(r2.items.map(x => x.name), ['01.png', '02.png', '03.png']);
    assert.equal(scanInvocations, 1, 'repeated scan on unchanged folder must hit mtime cache with zero extra cmd.exe/opendir');

    const rLimited = await listSiblingMedia(f3, { maxItems: 2 });
    assert.equal(rLimited.ok, true);
    assert.equal(rLimited.truncated, true);
    assert.deepEqual(rLimited.items.map(x => x.name), ['02.png', '03.png']);
    assert.equal(scanInvocations, 1, 'cached complete listing should also serve smaller maxItems slices accurately');

    const f4 = path.join(folder, '04.png');
    fs.writeFileSync(f4, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    const futureSec = (Date.now() + 5000) / 1000;
    fs.utimesSync(folder, futureSec, futureSec);
    const r3 = await listSiblingMedia(f1);
    assert.equal(r3.ok, true);
    assert.deepEqual(r3.items.map(x => x.name), ['01.png', '02.png', '03.png', '04.png']);
    assert.equal(scanInvocations, 2, 'folder mtime change must invalidate cache and rescan');

    const concFolder = path.join(dir, 'concurrent-case-check');
    fs.mkdirSync(concFolder);
    const cf1 = path.join(concFolder, 'Alpha_01.PNG');
    const cf2 = path.join(concFolder, 'Beta_02.PNG');
    const cf3 = path.join(concFolder, 'Gamma_03.PNG');
    fs.writeFileSync(cf1, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    fs.writeFileSync(cf2, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    fs.writeFileSync(cf3, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    const beforeConc = scanInvocations;
    const cf1Lookup = process.platform === 'win32' ? path.join(concFolder, 'alpha_01.png') : cf1;
    const [c1, c2, c3] = await Promise.all([
      listSiblingMedia(cf1Lookup, { maxItems: 2 }),
      listSiblingMedia(cf2),
      listSiblingMedia(cf3)
    ]);
    assert.equal(scanInvocations - beforeConc, 1, 'concurrent listSiblingMedia calls on same folder must coalesce into 1 OS scan');
    assert.equal(c1.ok, true);
    assert.equal(c1.truncated, true);
    assert.equal(c2.ok, true);
    assert.equal(c3.ok, true);
    assert.deepEqual(c2.items.map(x => x.name), ['Alpha_01.PNG', 'Beta_02.PNG', 'Gamma_03.PNG'], 'caller case mismatch on Windows must NEVER pollute cached real disk filenames');

    assert.equal(spawnCount, 0);
    if (process.platform === 'win32') {
      const hiddenOnlyDir = path.join(dir, 'hidden-only');
      fs.mkdirSync(hiddenOnlyDir);
      const soleHidden = path.join(hiddenOnlyDir, 'secret.png');
      fs.writeFileSync(soleHidden, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
      cp.execFileSync(path.join(process.env.SystemRoot, 'System32', 'attrib.exe'), ['+H', soleHidden], { windowsHide: true });
      const hiddenRes = await listSiblingMedia(soleHidden);
      assert.equal(hiddenRes.ok, true);
      assert.deepEqual(hiddenRes.items.map(x => x.name), ['secret.png']);
      assert.equal(hiddenRes.index, 0);
    }
  } finally {
    cp.spawn = origSpawn;
    fs.promises.opendir = origOpendir;
  }

  const lbSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'media-lightbox.js'), 'utf8');
  assert.match(lbSrc, /document\.hidden/);
  assert.match(lbSrc, /deferredHiddenTheme/);
  assert.match(lbSrc, /addEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
  assert.match(lbSrc, /removeEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
});

test('built renderer: media-lightbox defers DOM gallery scans while document.hidden === true and mounts on visibilitychange', { timeout: 35000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    contextMeterAPI.listSiblingMedia = async () => ({ ok: false });
    contextMeterAPI.readLocalMedia = async () => ({ ok: true, kind: 'metadata' });
    window.__hiddenFlag = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hiddenFlag });
    window.chat = document.createElement('div');
    chat.dataset.testid = 'agent-response';
    document.body.append(chat);
  });
  if (!page) return;
  const { evaluate, waitFor } = page;
  await waitFor('window.__AGContextMeter?.getPluginGate?.()?.listModules?.().some(m => m.id === "media-lightbox" && m.mounted)');
  await evaluate(`window.__hiddenFlag = true;
    const p = document.createElement('p');
    p.innerHTML = '<a href="file:///work/hidden-chart.png">hidden-chart.png</a>';
    chat.append(p);`);
  await new Promise(r => setTimeout(r, 120));
  assert.equal(await evaluate('chat.querySelectorAll("[data-ag-media-gallery]").length'), 0, 'gallery must NOT mount while document.hidden === true');
  await evaluate('window.__hiddenFlag = false; document.dispatchEvent(new Event("visibilitychange"));');
  await waitFor('chat.querySelectorAll("[data-ag-media-gallery]").length === 1');
  assert.equal(await evaluate('chat.querySelectorAll("[data-ag-media-gallery]").length'), 1);
});

test('Wave R2: real Chromium JS Flex full-width portrait masonry (4-up 2-col & 5-up 3-col >=99.5% width, <=1px col delta), Mermaid centering <=1px, zero-CLS 20-step scroll & click-bubble isolation', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir, function setup() {
    window.__AG_DISABLE_AUTO_MOUNT__ = true;
  });
  if (!page) return;
  const { evaluate } = page;
  const lbSrc = fs.readFileSync(path.resolve(__dirname, '../src/renderer/media-lightbox.js'), 'utf8');
  await evaluate(lbSrc);

  const report = await evaluate(`(async () => {
    const style = document.createElement('style');
    style.textContent = \`
      * { box-sizing: border-box; }
      body { margin: 0; padding: 0; background: #18181b; color: #f4f4f5; }
      #scroller { height: 520px; overflow-y: auto; padding: 16px; }
      [data-testid="conversation-view"] { width: 720px; margin: 0 auto; }
      .mermaid-wrapper { width: 280px; height: 140px; background: #27272a; border-radius: 8px; }
      .spacer { height: 2400px; }
    \`;
    document.head.append(style);
    document.body.innerHTML = \`
      <div id="scroller">
        <div data-testid="conversation-view" id="conv">
          <div data-testid="agent-response" id="resp">
            <div class="mermaid-wrapper w-fit max-w-full" id="mermaid-box">Mermaid Narrow Diagram</div>
            <p id="p4">
              <a href="file:///D:/pix/p1.svg">p1.svg</a>
              <a href="file:///D:/pix/p2.svg">p2.svg</a>
              <a href="file:///D:/pix/p3.svg">p3.svg</a>
              <a href="file:///D:/pix/p4.svg">p4.svg</a>
            </p>
            <p id="p5">
              <a href="file:///D:/pix/q1.svg">q1.svg</a>
              <a href="file:///D:/pix/q2.svg">q2.svg</a>
              <a href="file:///D:/pix/q3.svg">q3.svg</a>
              <a href="file:///D:/pix/q4.svg">q4.svg</a>
              <a href="file:///D:/pix/q5.svg">q5.svg</a>
            </p>
            <p id="p1">
              <a href="file:///D:/pix/single.svg">single.svg</a>
            </p>
            <ul id="bubble-list"><li id="bubble-li"><a href="file:///D:/pix/b1.svg">b1.svg</a></li></ul>
            <div class="spacer"></div>
          </div>
        </div>
      </div>
    \`;

    const dims = {
      'p1.svg': [600, 920], 'p2.svg': [600, 1040], 'p3.svg': [600, 840], 'p4.svg': [600, 980],
      'q1.svg': [600, 920], 'q2.svg': [600, 1040], 'q3.svg': [600, 840], 'q4.svg': [600, 980], 'q5.svg': [600, 900],
      'single.svg': [800, 500], 'b1.svg': [600, 400]
    };
    const makeSvg = (w, h) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><rect width="' + w + '" height="' + h + '" fill="#3b82f6"/></svg>';

    const lb = AGMediaLightbox.createMediaLightbox({
      mode: 'expanded',
      lightboxEnabled: true,
      lang: 'zh-CN',
      t: k => k,
      getTheme: () => 'dark',
      canReadFiles: () => true,
      readMedia: async ({ path }) => {
        const name = String(path || '').split('/').pop();
        const [w, h] = dims[name] || [600, 900];
        return { ok: true, kind: 'image', mime: 'image/svg+xml', name, base64: btoa(makeSvg(w, h)) };
      },
      listSiblingMedia: async () => ({ ok: false })
    });
    lb.start();

    const waitFrames = async (n = 4) => {
      for (let i = 0; i < n; i++) await new Promise(r => requestAnimationFrame(r));
    };
    await new Promise(r => setTimeout(r, 220));
    await waitFrames(4);

    // 1. Narrow Mermaid centering
    const convRect = document.getElementById('conv').getBoundingClientRect();
    const mRect = document.getElementById('mermaid-box').getBoundingClientRect();
    const mermaidDelta = Math.abs((mRect.left - convRect.left) - (convRect.right - mRect.right));

    // 2. 4-portrait masonry across 4 width tiers
    const g4Sr = document.getElementById('p4').nextElementSibling.shadowRoot;
    const g4Strip = g4Sr.querySelector('section.ag-gallery-grid');
    const columnCountCss = getComputedStyle(g4Strip).columnCount;
    const p4Metrics = [];
    for (const w of [576, 720, 896, 1120]) {
      document.getElementById('conv').style.width = w + 'px';
      window.dispatchEvent(new Event('resize'));
      await waitFrames(4);
      const srRect = g4Strip.getBoundingClientRect();
      const cols = Array.from(g4Sr.querySelectorAll('.ag-gal-masonry-col'));
      const rects = cols.map(c => c.getBoundingClientRect());
      p4Metrics.push({
        w,
        colCount: cols.length,
        ratio: rects.length >= 2 ? (rects[rects.length - 1].right - rects[0].left) / srRect.width : 0,
        colDelta: rects.length >= 2 ? Math.abs(rects[0].width - rects[1].width) : 999,
        cardDist: cols.map(c => c.querySelectorAll('.ag-gal-card').length)
      });
    }

    // 3. 5-portrait masonry at 720px & 896px
    const g5Sr = document.getElementById('p5').nextElementSibling.shadowRoot;
    const g5Strip = g5Sr.querySelector('section.ag-gallery-grid');
    const p5Metrics = [];
    for (const w of [720, 896]) {
      document.getElementById('conv').style.width = w + 'px';
      window.dispatchEvent(new Event('resize'));
      await waitFrames(4);
      const srRect = g5Strip.getBoundingClientRect();
      const cols = Array.from(g5Sr.querySelectorAll('.ag-gal-masonry-col'));
      const rects = cols.map(c => c.getBoundingClientRect());
      p5Metrics.push({
        w,
        colCount: cols.length,
        ratio: rects.length >= 3 ? (rects[rects.length - 1].right - rects[0].left) / srRect.width : 0,
        colDelta: rects.length >= 3 ? (Math.max(...rects.map(r => r.width)) - Math.min(...rects.map(r => r.width))) : 999,
        minCardsPerCol: cols.length ? Math.min(...cols.map(c => c.querySelectorAll('.ag-gal-card').length)) : 0
      });
    }

    // 4. Single image centering across 4 tiers
    const g1Sr = document.getElementById('p1').nextElementSibling.shadowRoot;
    const singleDeltas = [];
    for (const w of [576, 720, 896, 1120]) {
      document.getElementById('conv').style.width = w + 'px';
      window.dispatchEvent(new Event('resize'));
      await waitFrames(3);
      const box = g1Sr.querySelector('.ag-gal-media-box').getBoundingClientRect();
      const img = g1Sr.querySelector('.ag-gal-media-box > img').getBoundingClientRect();
      singleDeltas.push(Math.abs((img.left - box.left) - (box.right - img.right)));
    }

    // 5. 20-step scroll (10 down + 10 up): Card 01 height drift === 0px, CLS === 0, skeleton DOM preserved
    document.getElementById('conv').style.width = '720px';
    window.dispatchEvent(new Event('resize'));
    await waitFrames(4);
    let clsTotal = 0;
    let po = null;
    try {
      po = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) clsTotal += entry.value;
        }
      });
      po.observe({ type: 'layout-shift', buffered: false });
    } catch { }
    const scroller = document.getElementById('scroller');
    const card01 = g4Sr.querySelector('.ag-gal-card');
    const initCard01H = card01.getBoundingClientRect().height;
    let maxHeightDrift = 0;
    let skeletonIntact = true;
    for (let step = 1; step <= 10; step++) {
      scroller.scrollTop = step * 220;
      await waitFrames(2);
      const h = card01.getBoundingClientRect().height;
      maxHeightDrift = Math.max(maxHeightDrift, Math.abs(h - initCard01H));
      if (!card01.querySelector('.ag-gal-media-box') || !card01.querySelector('.ag-gal-meta')) skeletonIntact = false;
    }
    for (let step = 9; step >= 0; step--) {
      scroller.scrollTop = step * 220;
      await waitFrames(2);
      const h = card01.getBoundingClientRect().height;
      maxHeightDrift = Math.max(maxHeightDrift, Math.abs(h - initCard01H));
      if (!card01.querySelector('.ag-gal-media-box') || !card01.querySelector('.ag-gal-meta')) skeletonIntact = false;
    }
    await waitFrames(3);
    po?.disconnect();

    // 6. Click-bubble isolation inside <li> gallery
    let liClicks = 0;
    document.getElementById('bubble-li').addEventListener('click', () => { liClicks += 1; });
    const bHost = document.getElementById('bubble-li').querySelector('[data-ag-media-gallery]');
    bHost.shadowRoot.querySelector('.ag-gal-card').click();
    await waitFrames(2);

    // 7. Lazy-load portrait masonry stability: late-arriving varied aspects must NOT hop existing cards across columns
    const lazyP = document.createElement('p');
    lazyP.id = 'p-lazy-masonry';
    lazyP.innerHTML = Array.from({ length: 9 }, (_, i) => '<a href="file:///D:/pix/lz' + i + '.svg">lz' + i + '.svg</a>').join(' ');
    document.getElementById('resp').insertBefore(lazyP, document.querySelector('.spacer'));
    lazyP.scrollIntoView();
    await new Promise(r => setTimeout(r, 260));
    await waitFrames(4);
    const lazyHost = lazyP.nextElementSibling;
    const lazySr = lazyHost?.shadowRoot;
    const snapshotCols = () => lazySr ? Array.from(lazySr.querySelectorAll('.ag-gal-masonry-col')).map(c =>
      Array.from(c.querySelectorAll('.ag-gal-card')).map(el => el.querySelector('bdi')?.textContent || '')
    ) : [];
    const colsBefore = snapshotCols();
    // Simulate a late card reporting a dramatically taller aspect (0.42) without width change
    const lateCard = lazySr?.querySelectorAll('.ag-gal-card')[5];
    const lateImg = lateCard?.querySelector('.ag-gal-media-box > img');
    if (lateImg) {
      lateImg.src = 'data:image/svg+xml;base64,' + btoa(makeSvg(300, 720));
      await new Promise(r => setTimeout(r, 60));
      await waitFrames(4);
    }
    const colsAfter = snapshotCols();
    const lazyColsStable = colsBefore.length >= 2 && JSON.stringify(colsBefore) === JSON.stringify(colsAfter);

    lb.dispose();
    return {
      mermaidDelta, columnCountCss, p4Metrics, p5Metrics, singleDeltas,
      initCard01H, maxHeightDrift, clsTotal, skeletonIntact, liClicks, lazyColsStable
    };
  })()`);

  assert.equal(report.columnCountCss, 'auto', 'CSS column-count must be removed');
  assert.ok(report.mermaidDelta <= 1.0, `Mermaid centering delta > 1px: ${report.mermaidDelta}`);
  for (const m of report.p4Metrics) {
    assert.equal(m.colCount, 2, `4-portrait at ${m.w}px must use 2 cols`);
    assert.ok(m.ratio >= 0.995, `4-portrait width ratio at ${m.w}px < 99.5%: ${m.ratio}`);
    assert.ok(m.colDelta <= 1.0, `4-portrait col width delta at ${m.w}px > 1px: ${m.colDelta}`);
    assert.deepEqual(m.cardDist, [2, 2], `4-portrait must balance 2+2 at ${m.w}px`);
  }
  for (const m of report.p5Metrics) {
    assert.equal(m.colCount, 3, `5-portrait at ${m.w}px must use 3 cols`);
    assert.ok(m.ratio >= 0.995, `5-portrait width ratio at ${m.w}px < 99.5%: ${m.ratio}`);
    assert.ok(m.colDelta <= 1.0, `5-portrait col width delta at ${m.w}px > 1px: ${m.colDelta}`);
    assert.ok(m.minCardsPerCol >= 1, `5-portrait must have 0 empty cols at ${m.w}px`);
  }
  for (const d of report.singleDeltas) {
    assert.ok(d <= 1.5, `single image centering delta > 1.5px: ${d}`);
  }
  assert.ok(report.initCard01H > 120, `Card 01 initial height invalid: ${report.initCard01H}`);
  assert.equal(report.maxHeightDrift, 0, `Card 01 height drifted during 20-step scroll: ${report.maxHeightDrift}`);
  assert.equal(report.clsTotal, 0, `CLS must be 0 during scroll, got ${report.clsTotal}`);
  assert.equal(report.skeletonIntact, true, 'skeleton DOM must never be destroyed during scroll');
  assert.equal(report.liClicks, 0, 'gallery card click must not bubble to parent li');
  assert.equal(report.lazyColsStable, true, 'late-arriving portrait aspect must NOT hop cards across masonry columns');
});

test('Chromium: user-uploaded videos (composer Ade/DQb & sent A2d) preview directly in lightbox without hijacking remove/retry or non-video docs', { timeout: 45000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, click, waitFor, key, origin } = page;
  const sampleB64 = await evaluate('(' + async function recordShortClip() {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const out = new Promise(resolve => {
      rec.ondataavailable = async ev => {
        const buf = await ev.data.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        resolve(btoa(bin));
      };
    });
    rec.start();
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#338ced' : '#2fbf71';
      ctx.fillRect(0, 0, 160, 90);
      await new Promise(r => setTimeout(r, 45));
    }
    rec.stop();
    stream.getTracks().forEach(tr => tr.stop());
    return out;
  }.toString() + ')()');
  const diskVideoFile = mediaFixture().put('media_456_flushed.webm', Buffer.from(sampleB64, 'base64'));
  const diskReply = await readLocalMediaSlice(diskVideoFile, { origin });
  t.after(() => require('../lib/meter-media-preview').releaseMediaTicket(diskReply.ticket));

  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('window.__sampleB64=' + JSON.stringify(sampleB64) + ';window.__diskReply=' + JSON.stringify(diskReply) + ';window.__diskFilePath=' + JSON.stringify(diskVideoFile) + ';');

  await evaluate('(' + function setupUserVideoFixture() {
    const decodeSampleBytes = () => {
      const bin = atob(window.__sampleB64);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    };
    const posterPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const photoSvg = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#338ced"/></svg>');

    window.__events = { nativeOpen: 0, adeRemove: 0, dqbRemove: 0, dqbRetry: 0, pdfClick: 0, readCalls: [] };
    window.__revokedUrls = [];
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u) => { window.__revokedUrls.push(u); return origRevoke(u); };

    document.body.innerHTML = `
      <div class="surface-composer" data-testid="agent-input-box">
        <div id="ade-strip">
          <div id="ade-img-card" data-testid="input-attachment">
            <button id="ade-img-open" data-testid="input-attachment-open" type="button">
              <img id="ade-img" src="${photoSvg}" alt="shot.png">
            </button>
          </div>
          <div id="ade-vid-poster-card" data-testid="input-attachment">
            <button id="ade-vid-open" data-testid="input-attachment-open" type="button">
              <img id="ade-vid-img" src="${posterPng}" alt="Video">
            </button>
            <button id="ade-vid-rm" data-testid="input-attachment-remove" type="button">×</button>
          </div>
          <div id="ade-vid-chip" data-testid="input-attachment">
            <div class="chip-inner"><span>demo_clip.webm</span></div>
          </div>
          <div id="ade-pdf-chip" data-testid="input-attachment">
            <div class="chip-inner"><span>report.pdf</span></div>
          </div>
        </div>
        <div id="dqb-list" data-testid="chat-composer-attachments">
          <div id="dqb-vid" data-testid="chat-composer-attachment" data-attachment-id="att-v1" data-attachment-kind="file">
            <span id="dqb-vid-name">capture.webm</span>
            <button id="dqb-vid-retry" data-testid="chat-composer-attachment-retry" type="button">Retry</button>
            <button id="dqb-vid-rm" data-testid="chat-composer-attachment-remove" type="button">×</button>
          </div>
        </div>
        <input id="file-picker" type="file">
      </div>

      <section id="sent-msg-inline" data-testid="user-message">
        <div data-testid="user-message-media-scroll">
          <button id="sent-photo-btn" type="button"><img id="sent-photo" src="${photoSvg}" alt="diagram.png"></button>
          <button id="sent-vid-inline-btn" type="button"><img id="sent-vid-inline-img" data-testid="user-message-video-preview" src="${posterPng}" alt="Video"></button>
        </div>
      </section>

      <section id="sent-msg-disk" data-testid="user-message">
        <div data-testid="user-message-media-scroll">
          <button id="sent-vid-disk-btn" type="button" aria-label="Uploaded video"><span class="videocam-icon">▶</span></button>
        </div>
      </section>
    `;

    const adeVidCard = document.getElementById('ade-vid-poster-card');
    adeVidCard.__reactFiber$test = {
      memoizedProps: {
        item: {
          mimeType: 'video/webm',
          description: 'screen_rec.webm',
          payload: { case: 'inlineData', value: decodeSampleBytes() }
        },
        category: 'video'
      },
      return: null
    };
    document.getElementById('ade-vid-open').addEventListener('click', () => { window.__events.nativeOpen++; });
    document.getElementById('ade-vid-rm').addEventListener('click', () => { window.__events.adeRemove++; });
    document.getElementById('ade-pdf-chip').addEventListener('click', () => { window.__events.pdfClick++; });

    const dqbFile = new File([decodeSampleBytes()], 'capture.webm', { type: 'video/webm' });
    const dqbEl = document.getElementById('dqb-vid');
    dqbEl.__reactFiber$test = {
      memoizedProps: {},
      return: {
        memoizedProps: {
          attachments: [
            { id: 'att-v1', name: 'capture.webm', mimeType: 'video/webm', file: dqbFile }
          ]
        },
        return: null
      }
    };
    document.getElementById('dqb-vid-rm').addEventListener('click', () => { window.__events.dqbRemove++; });
    document.getElementById('dqb-vid-retry').addEventListener('click', () => { window.__events.dqbRetry++; });

    const sentInlineBtn = document.getElementById('sent-vid-inline-btn');
    sentInlineBtn.__reactFiber$test = {
      memoizedProps: {
        mediaItem: {
          mimeType: 'video/webm',
          description: 'repro.webm',
          uri: 'file:///' + window.__diskFilePath.replace(/\\/g, '/').replace(/^\/+/, ''),
          payload: { case: 'inlineData', value: decodeSampleBytes() }
        }
      },
      return: null
    };

    const sentDiskBtn = document.getElementById('sent-vid-disk-btn');
    sentDiskBtn.__reactFiber$test = {
      memoizedProps: {
        mediaItem: {
          mimeType: 'video/webm',
          description: 'flushed.webm',
          uri: 'file:///' + window.__diskFilePath.replace(/\\/g, '/').replace(/^\/+/, '')
        }
      },
      return: null
    };

    window.__viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      listSiblings: async () => ({ ok: false }),
      readMedia: async ({ path, release }) => {
        if (release) return { ok: true };
        window.__events.readCalls.push(path);
        return window.__diskReply;
      }
    });
    window.__viewer.start();

    const dt = new DataTransfer();
    dt.items.add(new File([decodeSampleBytes()], 'demo_clip.webm', { type: 'video/webm' }));
    const picker = document.getElementById('file-picker');
    picker.files = dt.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));

    window.lbRoot = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot || null;
  }.toString() + ')()');

  await click('document.getElementById("ade-vid-img")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  const case1 = await evaluate('(() => { const r = lbRoot(); const v = r.querySelector("video"); const fs = Array.from(r.querySelectorAll(".ag-fs-item .ag-fs-thumb")).map(el => el.style.backgroundImage); return { tag: v?.tagName, w: v?.videoWidth, h: v?.videoHeight, src: v?.getAttribute("src") || "", poster: v?.getAttribute("poster") || "", title: r.querySelector("header strong")?.textContent, vbarHidden: r.querySelector(".ag-lb-vbar")?.hidden, nativeOpen: __events.nativeOpen, filmThumbs: fs }; })()');
  assert.equal(case1.tag, 'VIDEO');
  assert.equal(case1.w, 160);
  assert.equal(case1.h, 90);
  assert.match(case1.src, /^blob:/);
  assert.match(case1.poster, /^data:image\/png/);
  assert.equal(case1.title, 'screen_rec.webm');
  assert.equal(case1.vbarHidden, false, 'Video playback bar must be visible for user-uploaded videos');
  assert.equal(case1.nativeOpen, 0, 'Must stopImmediatePropagation so Antigravity native EI modal does not double-open');
  assert.equal(case1.filmThumbs.some(bg => bg.includes('blob:')), false, 'Video filmstrip thumb must use poster image, never video blob URL');

  await key('ArrowLeft');
  await waitFor('lbRoot()?.querySelector("img")?.naturalWidth === 80');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'shot.png');
  await key('ArrowRight');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("ade-vid-chip")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'demo_clip.webm');
  assert.match(await evaluate('lbRoot().querySelector("video").getAttribute("src")'), /^blob:/);
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("dqb-vid-name")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'capture.webm');
  assert.match(await evaluate('lbRoot().querySelector("video").getAttribute("src")'), /^blob:/);
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("ade-pdf-chip")');
  await click('document.getElementById("ade-vid-rm")');
  await click('document.getElementById("dqb-vid-rm")');
  await click('document.getElementById("dqb-vid-retry")');
  const guardEvents = await evaluate('({ open: Boolean(lbRoot()), events: __events })');
  assert.equal(guardEvents.open, false, 'Non-video PDF chip and remove/retry buttons must never open lightbox');
  assert.equal(guardEvents.events.pdfClick, 1);
  assert.equal(guardEvents.events.adeRemove, 1);
  assert.equal(guardEvents.events.dqbRemove, 1);
  assert.equal(guardEvents.events.dqbRetry, 1);

  await click('document.getElementById("sent-vid-inline-img")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  const case5 = await evaluate('(() => { const r = lbRoot(); return { src: r.querySelector("video")?.getAttribute("src") || "", title: r.querySelector("header strong")?.textContent, progress: r.querySelector("[data-progress]")?.textContent, extHidden: r.querySelector(".external")?.hidden, readCount: __events.readCalls.length }; })()');
  assert.match(case5.src, /^blob:/);
  assert.equal(case5.title, 'repro.webm');
  assert.equal(case5.progress, '2 / 2');
  assert.equal(case5.extHidden, false, 'Reveal/open external controls must stay available when disk uri is present');
  assert.equal(case5.readCount, 0, 'In-memory inlineData video must play at 0ms without waiting for disk readMedia');
  await key('ArrowLeft');
  await waitFor('lbRoot()?.querySelector("img")?.naturalWidth === 80');
  assert.equal(await evaluate('lbRoot().querySelector("[data-progress]").textContent'), '1 / 2');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("sent-vid-disk-btn")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  const case6 = await evaluate('(() => { const r = lbRoot(); return { src: r.querySelector("video")?.getAttribute("src") || "", title: r.querySelector("header strong")?.textContent, reads: __events.readCalls }; })()');
  assert.equal(case6.src, diskReply.url);
  assert.equal(case6.title, 'flushed.webm');
  assert.equal(case6.reads.length, 1);
  await key('Escape');
  await waitFor('!lbRoot()');

  const revokedCount = await evaluate('(() => { window.__viewer.dispose(); return window.__revokedUrls.length; })()');
  assert.ok(revokedCount >= 3, `dispose() must revoke all video object URLs (revoked=${revokedCount})`);
});

test('Chromium: user-uploaded video review regressions (mixed sequential pairing, ellipsized labels, data-attachment-id, play icon overlay, generic-alt poster, fallback revealPath & byte size)', { timeout: 45000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, click, waitFor, key } = page;
  const sampleB64 = await evaluate('(' + async function recordShortClip2() {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const out = new Promise(resolve => {
      rec.ondataavailable = async ev => {
        const buf = await ev.data.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        resolve(btoa(bin));
      };
    });
    rec.start();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#e0a028' : '#338ced';
      ctx.fillRect(0, 0, 160, 90);
      await new Promise(r => setTimeout(r, 40));
    }
    rec.stop();
    stream.getTracks().forEach(tr => tr.stop());
    return out;
  }.toString() + ')()');

  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('window.__sampleB64=' + JSON.stringify(sampleB64) + ';');

  await evaluate('(' + function setupRegressionFixture() {
    const decodeSampleBytes = () => {
      const bin = atob(window.__sampleB64);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    };
    const posterPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const photoSvg = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#2fbf71"/></svg>');

    document.body.innerHTML = `
      <div class="surface-composer" id="comp-mixed" style="padding:12px;">
        <div data-testid="input-attachment" id="m-img" style="display:inline-block;width:60px;height:40px;"><img alt="preview" src="${photoSvg}" style="width:40px;height:40px;"></div>
        <div data-testid="input-attachment" id="m-vid1" aria-label="video" style="display:inline-block;width:90px;height:40px;"><span>Clip 0:12</span></div>
        <div data-testid="input-attachment" id="m-vid2" aria-label="video" style="display:inline-block;width:90px;height:40px;"><span>Clip 0:24</span></div>
        <div data-attachment-id="custom-v-99" id="m-custom" style="display:inline-block;width:100px;height:40px;"><span>custom_att.webm</span></div>
        <div data-testid="input-attachment" id="m-pdf" style="display:inline-block;width:90px;height:40px;"><span>notes.pdf</span></div>
        <input id="m-picker" type="file" multiple>
      </div>

      <div class="surface-composer" id="comp-generic-poster" style="padding:12px;">
        <div data-testid="input-attachment" id="g-vid-poster" style="display:inline-block;width:60px;height:40px;">
          <img id="g-vid-img" alt="attachment" src="${posterPng}" style="width:40px;height:40px;">
        </div>
        <input id="g-picker" type="file">
      </div>

      <section data-testid="user-message" id="sent-overlay-msg" style="padding:12px;">
        <div data-testid="user-message-video-preview" id="sent-overlay-wrap" style="position:relative;width:120px;height:48px;">
          <img id="sent-overlay-img" alt="video" src="${posterPng}" style="width:48px;height:48px;display:inline-block;">
          <span id="sent-play-badge" style="position:absolute;left:56px;top:6px;width:48px;height:32px;display:inline-block;">PLAY</span>
        </div>
      </section>

      <section data-testid="user-message" id="sent-bad-codec-msg" style="padding:12px;">
        <div data-testid="user-message-video-preview" id="sent-bad-wrap" style="width:80px;height:48px;">
          <img id="sent-bad-img" alt="video" src="${posterPng}" style="width:48px;height:48px;">
        </div>
      </section>
    `;

    document.getElementById('m-custom').__reactFiber$test = {
      memoizedProps: {
        attachment: {
          id: 'custom-v-99',
          mimeType: 'video/webm',
          name: 'custom_att.webm',
          payload: { case: 'inlineData', value: decodeSampleBytes() }
        }
      },
      return: null
    };

    document.getElementById('sent-overlay-wrap').__reactFiber$test = {
      memoizedProps: {
        mediaItem: {
          mimeType: 'video/webm',
          description: 'overlay_click.webm',
          payload: { case: 'inlineData', value: decodeSampleBytes() }
        }
      },
      return: null
    };

    const invalidMp4Bytes = new Uint8Array(2048);
    invalidMp4Bytes[4] = 0x66; invalidMp4Bytes[5] = 0x74; invalidMp4Bytes[6] = 0x79; invalidMp4Bytes[7] = 0x70;
    document.getElementById('sent-bad-wrap').__reactFiber$test = {
      memoizedProps: {
        mediaItem: {
          mimeType: 'video/mp4',
          description: 'hevc_clip.mov',
          uri: 'file:///C:/fake/hevc_clip.mov',
          payload: { case: 'inlineData', value: invalidMp4Bytes }
        }
      },
      return: null
    };

    window.__viewer2 = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      listSiblings: async () => ({ ok: false }),
      readMedia: async () => ({ ok: false, reason: 'unavailable' })
    });
    window.__viewer2.start();
    window.lbRoot = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot || null;

    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'photo_zero.png', { type: 'image/png' }));
    dt.items.add(new File([decodeSampleBytes()], 'first_clip.webm', { type: 'video/webm' }));
    dt.items.add(new File([decodeSampleBytes()], 'second_clip.webm', { type: 'video/webm' }));
    const picker = document.getElementById('m-picker');
    picker.files = dt.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  }.toString() + ')()');

  await click('document.getElementById("m-vid1")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  const v1 = await evaluate('({ title: lbRoot().querySelector("header strong").textContent, info: lbRoot().querySelector(".info").textContent })');
  assert.equal(v1.title, 'first_clip.webm', 'First video chip must pair with first_clip.webm, not second_clip.webm');
  assert.match(v1.info, /160 × 90 · \d/, 'In-memory video info must include dimensions AND byte size');
  await key('ArrowRight');
  await waitFor('lbRoot()?.querySelector("header strong")?.textContent === "second_clip.webm"');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("m-pdf")');
  assert.equal(await evaluate('Boolean(lbRoot())'), false, 'notes.pdf must never hijack captured video via index fallback');

  await click('document.getElementById("m-custom")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'custom_att.webm');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("sent-play-badge")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'overlay_click.webm');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("sent-bad-img")');
  await waitFor('Boolean(lbRoot()?.querySelector("[data-fallback]"))');
  const fb = await evaluate('({ extHidden: lbRoot().querySelector(".external").hidden, fbText: lbRoot().querySelector("[data-fallback]").textContent })');
  assert.equal(fb.extHidden, false, 'Fallback card for unplayable memory video with revealPath must keep external-open button visible');
  assert.match(fb.fbText, /2\.0 KiB/, 'Fallback card must include memory video byte size');
  await key('Escape');
  await waitFor('!lbRoot()');

  await evaluate('(() => { window.__viewer2.dispose(); window.__viewer2.start(); const bin = atob(window.__sampleB64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const dt = new DataTransfer(); dt.items.add(new File([u], "generic_alt_video.webm", { type: "video/webm" })); const p = document.getElementById("g-picker"); p.files = dt.files; p.dispatchEvent(new Event("change", { bubbles: true })); })()');
  await click('document.getElementById("g-vid-img")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 160');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'generic_alt_video.webm');
  await key('Escape');
  await waitFor('!lbRoot()');
  await evaluate('window.__viewer2.dispose()');
});

test('Chromium: security & lifecycle hardening for user-uploaded video chips (localized remove button, non-media substring filenames, and inlineData byte-budget LRU revocation)', { timeout: 45000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, click, waitFor, key } = page;
  const sampleB64 = await evaluate('(' + async function recordShortClip3() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 72;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const out = new Promise(resolve => {
      rec.ondataavailable = async ev => {
        const buf = await ev.data.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        resolve(btoa(bin));
      };
    });
    rec.start();
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#e0a028' : '#338ced';
      ctx.fillRect(0, 0, 128, 72);
      await new Promise(r => setTimeout(r, 40));
    }
    rec.stop();
    stream.getTracks().forEach(tr => tr.stop());
    return out;
  }.toString() + ')()');

  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));
  await evaluate('window.__sampleB64=' + JSON.stringify(sampleB64) + ';');

  await evaluate('(' + function setupHardeningFixture() {
    const decodeSampleBytes = () => {
      const bin = atob(window.__sampleB64);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    };
    const posterPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    window.__hEvents = { jaRemove: 0, bareXRemove: 0, txtClick: 0, extlessClick: 0 };
    window.__revokedInline = [];
    const origRevoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u) => { window.__revokedInline.push(u); return origRevoke(u); };

    document.body.innerHTML = `
      <div class="surface-composer" id="h-comp" style="padding:12px;">
        <div data-testid="input-attachment" id="h-txt-overlap" style="display:inline-block;width:120px;height:36px;"><span>demo_clip.webm.txt</span></div>
        <div data-testid="input-attachment" id="h-extless" style="display:inline-block;width:90px;height:36px;"><span>demo</span></div>
        <div data-testid="input-attachment" id="h-vid-card" style="display:inline-block;width:150px;height:40px;">
          <span id="h-vid-label">demo_clip.webm</span>
          <button id="h-ja-rm" type="button" aria-label="削除">×</button>
          <button id="h-bare-x" type="button">×</button>
        </div>
        <input id="h-picker" type="file">
      </div>
      <section data-testid="user-message" id="h-lru-msg" style="padding:12px;">
        <div data-testid="user-message-video-preview" id="h-lru-1" style="display:inline-block;width:60px;height:40px;"><img src="${posterPng}" alt="Video" style="width:40px;height:40px;"></div>
        <div data-testid="user-message-video-preview" id="h-lru-2" style="display:inline-block;width:60px;height:40px;"><img src="${posterPng}" alt="Video" style="width:40px;height:40px;"></div>
      </section>
    `;

    document.getElementById('h-txt-overlap').addEventListener('click', () => { window.__hEvents.txtClick++; });
    document.getElementById('h-extless').addEventListener('click', () => { window.__hEvents.extlessClick++; });
    document.getElementById('h-ja-rm').addEventListener('click', () => { window.__hEvents.jaRemove++; });
    document.getElementById('h-bare-x').addEventListener('click', () => { window.__hEvents.bareXRemove++; });

    const bytes1 = decodeSampleBytes();
    const bytes2 = decodeSampleBytes();
    document.getElementById('h-lru-1').__reactFiber$test = {
      memoizedProps: { mediaItem: { mimeType: 'video/webm', description: 'lru_one.webm', payload: { case: 'inlineData', value: bytes1 } } },
      return: null
    };
    document.getElementById('h-lru-2').__reactFiber$test = {
      memoizedProps: { mediaItem: { mimeType: 'video/webm', description: 'lru_two.webm', payload: { case: 'inlineData', value: bytes2 } } },
      return: null
    };

    window.__hViewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      listSiblings: async () => ({ ok: false }),
      readMedia: async () => ({ ok: false }),
      _maxInlineUrlBytes: Math.max(100, Math.floor(bytes1.byteLength * 1.2))
    });
    window.__hViewer.start();

    const dt = new DataTransfer();
    dt.items.add(new File([decodeSampleBytes()], 'demo_clip.webm', { type: 'video/webm' }));
    const p = document.getElementById('h-picker');
    p.files = dt.files;
    p.dispatchEvent(new Event('change', { bubbles: true }));
    window.lbRoot = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot || null;
  }.toString() + ')()');

  await click('document.getElementById("h-txt-overlap")');
  await click('document.getElementById("h-extless")');
  await click('document.getElementById("h-ja-rm")');
  await click('document.getElementById("h-bare-x")');
  const blockedCheck = await evaluate('({ open: Boolean(lbRoot()), events: window.__hEvents })');
  assert.equal(blockedCheck.open, false, 'Non-media substring chips and localized/bare remove buttons must never open lightbox');
  assert.deepEqual(blockedCheck.events, { jaRemove: 1, bareXRemove: 1, txtClick: 1, extlessClick: 1 });

  await click('document.getElementById("h-vid-label")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 128');
  assert.equal(await evaluate('lbRoot().querySelector("header strong").textContent'), 'demo_clip.webm');
  await key('Escape');
  await waitFor('!lbRoot()');

  await click('document.getElementById("h-lru-1")');
  await waitFor('lbRoot()?.querySelector("video")?.videoWidth === 128');
  assert.equal(await evaluate('window.__revokedInline.length'), 0, 'Active batch URLs must not be evicted while open in the same lightbox');
  await key('ArrowRight');
  await waitFor('lbRoot()?.querySelector("header strong")?.textContent === "lru_two.webm" && lbRoot()?.querySelector("video")?.videoWidth === 128');
  await key('Escape');
  await waitFor('!lbRoot()');
  assert.ok(await evaluate('window.__revokedInline.length >= 1'), 'Closing an over-budget inlineData batch must immediately revoke oldest non-active blob URL');
  await evaluate('window.__hViewer.dispose()');
});

test('Chromium: thinking/work-step inline gallery escapes single-line horizontal flex/truncate wrappers without clipping', { timeout: 45000 }, async t => {
  const page = await require('./isolated-browser').openTestBrowser(t, profile.homeDir, { width: 1280, height: 900 });
  if (!page) return;
  const { evaluate, waitFor, key } = page;
  await evaluate(fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8'));

  const initialReport = await evaluate(`(async () => {
    const svgOne = btoa('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="580"><rect width="420" height="580" fill="#2563eb"/><text x="20" y="40" fill="#fff" font-size="24">PAGE 01</text></svg>');
    const svgTwo = btoa('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360"><rect width="600" height="360" fill="#059669"/><text x="20" y="40" fill="#fff" font-size="24">PAGE 02</text></svg>');
    document.body.style.margin = '0';
    document.body.innerHTML =
      '<div data-testid="conversation-view" style="width:620px;padding:16px;box-sizing:border-box;">' +
      '  <div data-testid="agent-response" class="flex flex-col gap-1 w-full" style="display:flex;flex-direction:column;gap:4px;width:560px;box-sizing:border-box;">' +
      '    <div data-step-rows="true" class="contents" style="display:contents;">' +
      '      <div id="vf-step" data-testid="view-file-step" class="flex flex-col" style="display:flex;flex-direction:column;width:100%;">' +
      '        <div id="vf-title" role="button" tabindex="0" class="group flex w-full min-w-0 items-center min-h-8 py-1 px-2 select-none" style="display:flex;width:100%;min-width:0;align-items:center;min-height:32px;padding:4px 8px;box-sizing:border-box;">' +
      '          <div class="flex min-w-0 items-center gap-x-1" style="display:flex;min-width:0;align-items:center;gap:4px;">' +
      '            <div class="truncate" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
      '              <div id="vf-m0" class="flex flex-row items-center gap-1 overflow-hidden whitespace-nowrap" style="display:flex;flex-direction:row;align-items:center;gap:4px;overflow:hidden;white-space:nowrap;">' +
      '                <span>Analyzed</span>' +
      '                <span id="vf-wrap" class="inline-flex" style="display:inline-flex;align-items:center;">' +
      '                  <span id="vf-chip" data-uri="file:///w/page_01.png">page_01.png</span>' +
      '                </span>' +
      '              </div>' +
      '            </div>' +
      '          </div>' +
      '        </div>' +
      '      </div>' +
      '      <div id="anon-step" class="flex flex-col" style="display:flex;flex-direction:column;width:100%;">' +
      '        <div id="anon-title" class="group flex w-full min-w-0 items-center" style="display:flex;width:100%;min-width:0;align-items:center;">' +
      '          <div class="min-w-0 flex-1 overflow-hidden" style="min-width:0;flex:1 1 0%;overflow:hidden;">' +
      '            <span class="flex flex-row items-center gap-1" style="display:flex;flex-direction:row;align-items:center;gap:4px;">' +
      '              <span>Compared</span>' +
      '              <span data-uri="file:///w/cmp_a.png">cmp_a.png</span>' +
      '              <span data-uri="file:///w/cmp_b.png">cmp_b.png</span>' +
      '            </span>' +
      '          </div>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <div data-markdown-root>' +
      '      <p id="md-p">See <a href="file:///w/page_01.png">page_01.png</a></p>' +
      '      <ul><li id="md-li">Item <a href="file:///w/page_02.png">page_02.png</a></li></ul>' +
      '      <div id="art-card" data-testid="artifact-card" class="flex items-center" style="display:flex;align-items:center;">' +
      '        <span data-uri="file:///w/page_01.png">artifact.png</span>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    window.__vfTitleClicks = 0;
    document.getElementById('vf-title').addEventListener('click', () => { window.__vfTitleClicks += 1; });

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      mode: 'expanded',
      lightboxEnabled: true,
      readMedia: async ({ path }) => ({
        ok: true,
        kind: 'image',
        mime: 'image/svg+xml',
        base64: path.includes('page_02') || path.includes('cmp_b') ? svgTwo : svgOne,
        bytes: 180
      }),
      listSiblings: async () => ({ ok: false })
    });
    window.__stepViewer = viewer;
    viewer.start();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))));

    const vfStep = document.getElementById('vf-step');
    const vfTitle = document.getElementById('vf-title');
    const vfGal = vfStep.querySelector('[data-ag-media-gallery]');
    const vfStepRect = vfStep.getBoundingClientRect();
    const vfTitleRect = vfTitle.getBoundingClientRect();
    const vfGalRect = vfGal?.getBoundingClientRect() || null;
    const vfCardRect = vfGal?.shadowRoot?.querySelector('button.ag-gal-card')?.getBoundingClientRect() || null;

    const anonStep = document.getElementById('anon-step');
    const anonTitle = document.getElementById('anon-title');
    const anonGals = Array.from(anonStep.querySelectorAll('[data-ag-media-gallery]'));
    const anonSummary = anonGals[0]?.shadowRoot?.querySelector('summary')?.textContent || '';

    // Click gallery summary (collapse then re-expand) and card to ensure host role="button" step row is never triggered
    const summaryEl = vfGal?.shadowRoot?.querySelector('summary');
    summaryEl?.click();
    summaryEl?.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    vfGal?.shadowRoot?.querySelector('button.ag-gal-card')?.click();
    await new Promise(r => setTimeout(r, 80));
    const lightboxOpened = Boolean(document.querySelector('[data-ag-media-lightbox]'));

    return {
      vfGalCount: vfStep.querySelectorAll('[data-ag-media-gallery]').length,
      vfGalParentId: vfGal?.parentElement?.id || '',
      vfGalPrevId: vfGal?.previousElementSibling?.id || '',
      vfInsideTitleRow: Boolean(vfGal && vfTitle.contains(vfGal)),
      vfTitleHeight: Math.round(vfTitleRect.height),
      vfStepWidth: Math.round(vfStepRect.width),
      vfGalTop: vfGalRect ? Math.round(vfGalRect.top) : -1,
      vfTitleBottom: Math.round(vfTitleRect.bottom),
      vfGalLeft: vfGalRect ? Math.round(vfGalRect.left) : -1,
      vfStepLeft: Math.round(vfStepRect.left),
      vfGalRight: vfGalRect ? Math.round(vfGalRect.right) : -1,
      vfStepRight: Math.round(vfStepRect.right),
      vfGalWidth: vfGalRect ? Math.round(vfGalRect.width) : 0,
      vfCardRight: vfCardRect ? Math.round(vfCardRect.right) : -1,
      vfCardWidth: vfCardRect ? Math.round(vfCardRect.width) : 0,
      vfTitleClicks: window.__vfTitleClicks,
      lightboxOpened,
      anonGalCount: anonGals.length,
      anonGalParentId: anonGals[0]?.parentElement?.id || '',
      anonGalPrevId: anonGals[0]?.previousElementSibling?.id || '',
      anonSummary,
      mdPNextIsGal: Boolean(document.getElementById('md-p').nextElementSibling?.hasAttribute('data-ag-media-gallery')),
      mdLiContainsGal: Boolean(document.getElementById('md-li').querySelector(':scope > [data-ag-media-gallery]')),
      artCardNextIsGal: Boolean(document.getElementById('art-card').nextElementSibling?.hasAttribute('data-ag-media-gallery'))
    };
  })()`);

  assert.equal(initialReport.vfGalCount, 1);
  assert.equal(initialReport.vfGalParentId, 'vf-step', 'gallery must escape horizontal M0/truncate/title row into L0 flex-col container');
  assert.equal(initialReport.vfGalPrevId, 'vf-title', 'gallery must mount immediately after the step title row');
  assert.equal(initialReport.vfInsideTitleRow, false, 'gallery must not be nested inside role="button" title row');
  assert.ok(initialReport.vfTitleHeight < 60, `step title row must remain compact single-line (got ${initialReport.vfTitleHeight}px)`);
  assert.ok(initialReport.vfGalTop >= initialReport.vfTitleBottom - 1, `gallery top (${initialReport.vfGalTop}) must sit below title row bottom (${initialReport.vfTitleBottom})`);
  assert.ok(initialReport.vfGalLeft >= initialReport.vfStepLeft - 1 && initialReport.vfGalRight <= initialReport.vfStepRight + 1, `gallery horizontal bounds (${initialReport.vfGalLeft}..${initialReport.vfGalRight}) must fit inside step bounds (${initialReport.vfStepLeft}..${initialReport.vfStepRight})`);
  assert.ok(initialReport.vfGalWidth >= initialReport.vfStepWidth - 2, `gallery width (${initialReport.vfGalWidth}) must span full step width (${initialReport.vfStepWidth})`);
  assert.ok(initialReport.vfCardRight <= initialReport.vfStepRight + 1 && initialReport.vfCardWidth >= initialReport.vfStepWidth - 24, `gallery card (${initialReport.vfCardWidth}px, right=${initialReport.vfCardRight}) must not be right-clipped against step (${initialReport.vfStepRight})`);
  assert.equal(initialReport.lightboxOpened, true, 'clicking escaped gallery card must open lightbox');
  assert.equal(initialReport.vfTitleClicks, 0, 'clicking escaped gallery summary/card must never trigger host role="button" step toggle');

  assert.equal(initialReport.anonGalCount, 1, 'anonymous L0/Qpd step with 2 chips must merge into a single gallery');
  assert.equal(initialReport.anonGalParentId, 'anon-step');
  assert.equal(initialReport.anonGalPrevId, 'anon-title');
  assert.match(initialReport.anonSummary, /·\s*2\b/, 'merged anonymous step gallery must show count 2');

  assert.equal(initialReport.mdPNextIsGal, true, 'Markdown <p> gallery placement must remain after <p>');
  assert.equal(initialReport.mdLiContainsGal, true, 'Markdown <li> gallery placement must remain inside <li>');
  assert.equal(initialReport.artCardNextIsGal, true, 'artifact-card gallery placement must remain after artifact-card');

  await key('Escape');
  await waitFor('!document.querySelector("[data-ag-media-lightbox]")');

  const mutationReport = await evaluate(`(async () => {
    const chip = document.getElementById('vf-chip');
    chip.setAttribute('data-uri', 'file:///w/page_02.png');
    await new Promise(r => setTimeout(r, 80));
    const afterAttrCardLabel = document.getElementById('vf-step').querySelector('[data-ag-media-gallery]')?.shadowRoot?.querySelector('.ag-gal-meta bdi')?.textContent || '';
    const afterAttrCount = document.getElementById('vf-step').querySelectorAll('[data-ag-media-gallery]').length;

    chip.remove();
    await new Promise(r => setTimeout(r, 80));
    const afterRemoveCount = document.getElementById('vf-step').querySelectorAll('[data-ag-media-gallery]').length;
    window.__stepViewer.dispose();
    return { afterAttrCardLabel, afterAttrCount, afterRemoveCount };
  })()`);

  assert.equal(mutationReport.afterAttrCount, 1);
  assert.equal(mutationReport.afterAttrCardLabel, 'page_02.png', 'updating data-uri inside M0 must refresh escaped gallery in-place');
  assert.equal(mutationReport.afterRemoveCount, 0, 'removing data-uri chip inside M0 must cleanly dispose escaped gallery');
});
