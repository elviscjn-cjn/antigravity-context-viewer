'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isolateTestProfile } = require('./isolated-profile');
const profile = isolateTestProfile();

const LIGHTBOX_SRC = fs.readFileSync(path.join(__dirname, '../src/renderer/media-lightbox.js'), 'utf8');

test('Issue #495 (Chromium): j5b cleared inlineData + degraded JI.props.src() thumb + tempmediaStorage ENOENT + 22-hop xI Fiber + non-zero byteOffset Uint8Array + button edge click open HD in 0ms', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  const report = await evaluate(`(async () => {
    async function makePngBytes(w, h, color) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(4, 4, Math.max(4, Math.floor(w / 3)), Math.max(4, Math.floor(h / 3)));
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    function bytesToDataUrl(u8, mime = 'image/png') {
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:' + mime + ';base64,' + btoa(bin);
    }

    const thumbBytes = await makePngBytes(32, 20, '#334155');
    const hdBytesRaw = await makePngBytes(420, 240, '#2563eb');
    const thumbDataUrl = bytesToDataUrl(thumbBytes);

    // Build a non-zero byteOffset Uint8Array slice (simulates protobuf decoded buffer view with leading framing bytes)
    const padded = new ArrayBuffer(13 + hdBytesRaw.byteLength + 7);
    const paddedU8 = new Uint8Array(padded);
    paddedU8.fill(0xaa);
    const hdSlice = new Uint8Array(padded, 13, hdBytesRaw.byteLength);
    hdSlice.set(hdBytesRaw);

    let createObjUrlCalls = 0;
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (...args) => {
      createObjUrlCalls += 1;
      return origCreateObjectURL(...args);
    };

    const diskReads = [];
    const reveals = [];
    document.body.innerHTML = '<div data-testid="agent-input-box" id="composer"></div><div id="messages"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      mode: 'expanded',
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        diskReads.push(String(path || ''));
        return { ok: false, reason: 'file_not_found' };
      },
      revealFile: async file => {
        reveals.push(String(file || ''));
        return { ok: true };
      },
      listSiblings: async () => ({ ok: false })
    });
    window.__v495 = viewer;
    viewer.start();

    // Phase 1: Mount composer attachment with HD inlineData Uint8Array slice — DO NOT preview in composer
    const compCard = document.createElement('div');
    compCard.dataset.testid = 'input-attachment';
    const compBtn = document.createElement('button');
    compBtn.type = 'button';
    compBtn.setAttribute('aria-label', 'report_shot.png');
    const compImg = document.createElement('img');
    compImg.alt = '图片 1';
    compImg.src = thumbDataUrl;
    compImg.__reactFiber$comp = {
      memoizedProps: {
        mediaItem: {
          description: 'report_shot.png',
          mimeType: 'image/png',
          payload: { case: 'inlineData', value: hdSlice }
        }
      },
      return: null
    };
    compBtn.append(compImg);
    compCard.append(compBtn);
    document.getElementById('composer').append(compCard);

    // Allow MutationObserver microtask to index synchronously without eagerly creating ObjectURLs
    await new Promise(r => setTimeout(r, 30));
    const createCallsBeforeClick = createObjUrlCalls;

    // Phase 2: User presses Enter -> composer clears, sent user message mounts with:
    // - 22-hop React Fiber chain (xI ContextMenu Portal/Root/Trigger -> II -> JI -> Vwd)
    // - Vwd mediaItem has inlineData wiped to 0 bytes by j5b.getMedia() + tempmediaStorage URI (ENOENT during migration)
    // - JI props.src() degrades to returning thumbDataUrl (exact same string as img.src) + originalFilePath shadowed by description
    compCard.remove();
    const step = document.createElement('section');
    step.dataset.testid = 'user-input-step';
    step.innerHTML = '<img data-testid="user-avatar" src="' + thumbDataUrl + '" alt="avatar" width="24" height="24">'
      + '<div data-testid="user-message-media-scroll" id="scroll">'
      + '  <div class="wrap">'
      + '    <button id="sent-btn" type="button" aria-label="report_shot.png" style="padding:14px;display:inline-flex">'
      + '      <img id="sent-img" src="' + thumbDataUrl + '" alt="图片 1" width="64" height="40">'
      + '    </button>'
      + '    <button id="remove-btn" type="button" aria-label="Remove attachment">x</button>'
      + '  </div>'
      + '</div>';
    document.getElementById('messages').append(step);

    const stagedUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_1798020000_abcd.png';
    const vwdFiber = {
      memoizedProps: {
        index: 0,
        mediaItem: {
          description: 'report_shot.png',
          mimeType: 'image/png',
          uri: stagedUri,
          payload: { case: 'inlineData', value: new Uint8Array(0) }
        }
      },
      return: null
    };
    let chain = vwdFiber;
    // 18 intermediate ContextMenu (xI) / wrapper Fiber nodes -> Vwd sits at depth 21 (> old 16-hop limit)
    for (let hop = 0; hop < 18; hop++) {
      chain = { memoizedProps: { wrapperHop: hop }, return: chain };
    }
    const jiFiber = {
      memoizedProps: {
        originalFilePath: 'report_shot.png',
        src: () => thumbDataUrl
      },
      return: chain
    };
    const btnFiber = { memoizedProps: {}, return: jiFiber };
    document.getElementById('sent-img').__reactFiber$sent = { memoizedProps: {}, return: btnFiber };
    await new Promise(r => setTimeout(r, 30));

    window.__modal495 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    window.__diskReads495 = diskReads;
    window.__reveals495 = reveals;
    window.__stagedUri495 = stagedUri;
    window.__hdBytesLen495 = hdBytesRaw.byteLength;
    window.__restoreObjUrl = () => { URL.createObjectURL = origCreateObjectURL; };
    return { createCallsBeforeClick };
  })()`);

  assert.equal(report.createCallsBeforeClick, 0, 'pre-indexing must store raw bytes/File refs with ZERO eager URL.createObjectURL calls');

  // 1) Click the sent single image -> must open 420x240 HD in 0ms with 0 disk reads
  await click('document.getElementById("sent-img")');
  await waitFor('window.__modal495()?.querySelector("dialog[open] img")?.naturalWidth === 420');
  const firstOpen = await evaluate(`(() => {
    const sr = window.__modal495();
    const img = sr.querySelector('img');
    return {
      w: img.naturalWidth,
      h: img.naturalHeight,
      badge: sr.querySelector('[data-hd-badge]').dataset.hdBadge,
      title: sr.querySelector('header strong').textContent,
      info: sr.querySelector('.info').textContent,
      externalHidden: sr.querySelector('.external').hidden,
      diskReadCount: window.__diskReads495.length
    };
  })()`);
  assert.equal(firstOpen.w, 420);
  assert.equal(firstOpen.h, 240);
  assert.equal(firstOpen.badge, 'hd');
  assert.equal(firstOpen.title, 'report_shot.png');
  assert.match(firstOpen.info, /420 × 240/, 'header info must show HD dimensions');
  assert.match(firstOpen.info, /(?:KiB|B)/, 'header info must show byte size from inlineData');
  assert.equal(firstOpen.externalHidden, false, 'reveal button must stay enabled by walking 22 Fiber hops to Vwd.mediaItem.uri');
  assert.equal(firstOpen.diskReadCount, 0, 'HD image must open directly from memory in 0ms without calling readMedia');

  // Verify reveal button targets the deep Vwd.mediaItem.uri
  await click('window.__modal495().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__reveals495.length === 1');
  assert.equal(await evaluate('window.__reveals495[0] === window.__stagedUri495'), true);
  await key('Escape');
  await waitFor('!window.__modal495()');

  // 2) Clicking the outer <button> 14px edge padding (not the inner <img>) must also open HD lightbox
  const btnEdge = await evaluate(`(() => {
    const r = document.getElementById('sent-btn').getBoundingClientRect();
    return { x: Math.round(r.left + 4), y: Math.round(r.top + 4) };
  })()`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x: btnEdge.x, y: btnEdge.y, button: 'left', clickCount: 1 });
  }
  await waitFor('window.__modal495()?.querySelector("dialog[open] img")?.naturalWidth === 420');
  assert.equal(await evaluate('window.__modal495().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modal495()');

  // 3) Clicking a Remove button inside the same wrapper must NOT trigger the lightbox
  await click('document.getElementById("remove-btn")');
  await new Promise(r => setTimeout(r, 80));
  assert.equal(await evaluate('!window.__modal495()'), true, 'remove button must never open lightbox');

  await evaluate('window.__restoreObjUrl(); window.__v495.dispose();');
});

test('Issue #495 (Chromium): degraded JI.props.src() thumbnail never short-circuits Layer 1 capturedList, reads button aria-label, and rejects mismatched filenames', { timeout: 40000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePngBytes(w, h, color) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    function bytesToDataUrl(u8) {
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:image/png;base64,' + btoa(bin);
    }

    const thumbUrl = bytesToDataUrl(await makePngBytes(36, 22, '#475569'));
    const hdBytes = await makePngBytes(480, 270, '#10b981');
    const hdFile = new File([hdBytes], 'solo_diagram.png', { type: 'image/png' });

    document.body.innerHTML = '<input id="picker" type="file">'
      + '<section data-testid="user-input-step" id="msg1"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="solo_diagram.png"><img id="img-match" src="' + thumbUrl + '" alt="Image 1"></button>'
      + '</div></section>'
      + '<section data-testid="user-input-step" id="msg2"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="unrelated_old_photo.png"><img id="img-other" src="' + thumbUrl + '" alt="Image 2"></button>'
      + '</div></section>';

    const diskReads = [];
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => { diskReads.push(path); return { ok: false, reason: 'file_not_found' }; }
    });
    window.__v495_l1 = viewer;
    window.__l1Reads = diskReads;
    window.__modalL1 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Capture File via input change without ever rendering a composer <img>
    const dt = new DataTransfer();
    dt.items.add(hdFile);
    const picker = document.getElementById('picker');
    picker.files = dt.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));

    // Both sent messages have degraded JI.props.src() returning thumbUrl & empty inlineData
    for (const id of ['img-match', 'img-other']) {
      document.getElementById(id).__reactFiber$ji = {
        memoizedProps: {
          src: () => thumbUrl,
          mediaItem: { payload: { case: 'inlineData', value: new Uint8Array(0) }, uri: 'file:///tmp/migrated_gone.png' }
        },
        return: null
      };
    }
  })()`);

  // 1) img-match must bypass degraded JI.props.src() thumb and resolve 480x270 HD via Layer 1 + button[aria-label]
  await click('document.getElementById("img-match")');
  await waitFor('window.__modalL1()?.querySelector("dialog[open] img")?.naturalWidth === 480');
  assert.equal(await evaluate('window.__modalL1().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__l1Reads.length'), 0);
  await key('Escape');
  await waitFor('!window.__modalL1()');

  // 2) img-other shares the exact same synthetic thumbUrl, but has a clearly different meaningful aria-label ->
  //    thumbHdStore lookup MUST reject filename mismatch instead of showing solo_diagram.png for unrelated_old_photo.png!
  await click('document.getElementById("img-other")');
  await waitFor('window.__modalL1()?.querySelector("dialog[open] img")?.naturalWidth === 36');
  assert.equal(await evaluate('window.__modalL1().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalL1()');
  await evaluate('window.__v495_l1.dispose()');
});

test('Issue #495 (Chromium): Wwd props.media[index] fallback resists avatar offset & single->multi->re-single flow stays HD in 0ms', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePngBytes(w, h, color) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    function bytesToDataUrl(u8) {
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:image/png;base64,' + btoa(bin);
    }

    const thumbA = bytesToDataUrl(await makePngBytes(30, 20, '#64748b'));
    const thumbB = bytesToDataUrl(await makePngBytes(30, 20, '#78716c'));
    const hdA = await makePngBytes(420, 240, '#ef4444');
    const hdB = await makePngBytes(512, 300, '#f59e0b');

    document.body.innerHTML = '<div data-testid="agent-input-box" id="comp"></div><div id="feed"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__v495_wwd = viewer;
    window.__modalWwd = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Pre-index image A in composer, then remove composer card
    const cNode = document.createElement('div');
    cNode.dataset.testid = 'input-attachment';
    const cImg = document.createElement('img');
    cImg.src = thumbA;
    cImg.alt = 'Image 1';
    cImg.__reactFiber$c = {
      memoizedProps: { mediaItem: { description: 'photo_a.png', payload: { case: 'inlineData', value: hdA } } },
      return: null
    };
    cNode.append(cImg);
    document.getElementById('comp').append(cNode);
    await new Promise(r => setTimeout(r, 30));
    cNode.remove();

    // Multi-image sent message WITH leading user avatar <img> (must NOT shift Wwd props.media[index]!)
    const multiStep = document.createElement('section');
    multiStep.dataset.testid = 'user-input-step';
    multiStep.innerHTML = '<img class="user-avatar" src="' + thumbA + '" alt="me">'
      + '<div data-testid="user-message-media-scroll" id="multi-scroll">'
      + '  <button aria-label="photo_a.png"><img id="m-img-0" src="' + thumbA + '" alt="Image 1"></button>'
      + '  <button aria-label="photo_b.png"><img id="m-img-1" src="' + thumbB + '" alt="Image 2"></button>'
      + '</div>';
    document.getElementById('feed').append(multiStep);
    // Attach Wwd props.media array ONLY (no per-item Vwd mediaItem): item 0 wiped, item 1 keeps live inlineData
    const wwdFiber = {
      memoizedProps: {
        media: [
          { description: 'photo_a.png', payload: { case: 'inlineData', value: new Uint8Array(0) } },
          { description: 'photo_b.png', payload: { case: 'inlineData', value: hdB } }
        ]
      },
      return: null
    };
    document.getElementById('multi-scroll').__reactFiber$wwd = wwdFiber;
    document.getElementById('m-img-0').__reactFiber$i0 = { memoizedProps: { src: () => thumbA }, return: wwdFiber };
    document.getElementById('m-img-1').__reactFiber$i1 = { memoizedProps: { src: () => thumbB }, return: wwdFiber };

    // Later single re-send of the exact same image A with wiped inlineData and no disk file
    const resendStep = document.createElement('section');
    resendStep.dataset.testid = 'user-input-step';
    resendStep.innerHTML = '<div data-testid="user-message-media-scroll">'
      + '  <button aria-label="Image 1"><img id="resend-a" src="' + thumbA + '" alt="Image 1"></button>'
      + '</div>';
    document.getElementById('feed').append(resendStep);
    document.getElementById('resend-a').__reactFiber$r = {
      memoizedProps: { src: () => thumbA, mediaItem: { payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    await new Promise(r => setTimeout(r, 30));
  })()`);

  // Item 0 (wiped) resolves 420x240 via thumbHdStore
  await click('document.getElementById("m-img-0")');
  await waitFor('window.__modalWwd()?.querySelector("dialog[open] img")?.naturalWidth === 420');
  await key('Escape');
  await waitFor('!window.__modalWwd()');

  // Item 1 (live in Wwd props.media[1]) resolves 512x300 despite leading avatar <img>
  await click('document.getElementById("m-img-1")');
  await waitFor('window.__modalWwd()?.querySelector("dialog[open] img")?.naturalWidth === 512');
  await key('Escape');
  await waitFor('!window.__modalWwd()');

  // Re-sent single image A resolves 420x240 immediately even with generic aria-label="Image 1"
  await click('document.getElementById("resend-a")');
  await waitFor('window.__modalWwd()?.querySelector("dialog[open] img")?.naturalWidth === 420');
  assert.equal(await evaluate('window.__modalWwd().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalWwd()');
  await evaluate('window.__v495_wwd.dispose()');
});

test('Issue #495 (Chromium): thumbHdStore enforces 24-entry LRU cap, 48 MiB byte cap, and full dispose() cleanup', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  const lruStats = await evaluate(`(async () => {
    async function makePngBytes(w, h, r, g, b) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
      ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(res => c.toBlob(res, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    function bytesToDataUrl(u8) {
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:image/png;base64,' + btoa(bin);
    }

    let eagerObjUrls = 0;
    const origCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (...args) => { eagerObjUrls += 1; return origCreate(...args); };

    document.body.innerHTML = '<div data-testid="agent-input-box" id="comp"></div><div id="sent"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__v495_lru = viewer;
    window.__modalLru = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    const hdBytes = await makePngBytes(360, 200, 30, 144, 255);
    const thumbs = [];
    for (let i = 0; i < 30; i++) {
      const tUrl = bytesToDataUrl(await makePngBytes(24, 16, (i * 8) % 250, (i * 13) % 250, 90));
      thumbs.push(tUrl);
      const card = document.createElement('div');
      card.dataset.testid = 'input-attachment';
      const img = document.createElement('img');
      img.src = tUrl;
      img.alt = 'Image ' + (i + 1);
      img.__reactFiber$lru = {
        memoizedProps: { mediaItem: { payload: { case: 'inlineData', value: hdBytes } } },
        return: null
      };
      card.append(img);
      document.getElementById('comp').append(card);
    }
    await new Promise(r => setTimeout(r, 60));
    const eagerCallsAfter30 = eagerObjUrls;
    URL.createObjectURL = origCreate;
    document.getElementById('comp').innerHTML = '';

    // Mount sent messages for index 0 (evicted beyond 24-entry LRU) and index 29 (most recent, retained)
    document.getElementById('sent').innerHTML = ''
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="lru-old" src="' + thumbs[0] + '" alt="Image 1"></div>'
      + '</div></section>'
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="lru-new" src="' + thumbs[29] + '" alt="Image 30"></div>'
      + '</div></section>';

    window.__thumb29 = thumbs[29];
    return { eagerCallsAfter30 };
  })()`);

  assert.equal(lruStats.eagerCallsAfter30, 0, '30 composer thumbnails must trigger 0 eager createObjectURL calls');

  // Oldest entry (index 0) was evicted by 24-entry cap -> falls back to 24x16 thumbnail
  await click('document.getElementById("lru-old")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 24');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  // Newest entry (index 29) retained in LRU -> opens 360x200 HD in 0ms
  await click('document.getElementById("lru-new")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 360');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  // Verify 48 MiB total byte cap evicts older large Files (4 x 18 MiB = 72 MiB > 48 MiB; only last 2 = 36 MiB fit!)
  await evaluate(`(async () => {
    async function makeThumb(seed) {
      const c = document.createElement('canvas');
      c.width = 28; c.height = 18;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgb(' + seed + ', 80, 120)';
      ctx.fillRect(0, 0, 28, 18);
      const blob = await new Promise(res => c.toBlob(res, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:image/png;base64,' + btoa(bin);
    }
    const hdSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="300"><rect width="500" height="300" fill="#8b5cf6"/></svg>';
    const makeBigMockFile = (name) => {
      const f = new File([hdSvg], name, { type: 'image/svg+xml' });
      Object.defineProperty(f, 'size', { value: 18 * 1024 * 1024 });
      return f;
    };
    const bigThumbs = [];
    for (let i = 0; i < 4; i++) {
      const tUrl = await makeThumb(40 + i * 50);
      bigThumbs.push(tUrl);
      const card = document.createElement('div');
      card.dataset.testid = 'input-attachment';
      const img = document.createElement('img');
      img.src = tUrl;
      img.alt = 'Image ' + (i + 1);
      img.__reactFiber$big = {
        memoizedProps: { mediaItem: { file: makeBigMockFile('big_' + i + '.svg') } },
        return: null
      };
      card.append(img);
      document.getElementById('comp').append(card);
    }
    await new Promise(r => setTimeout(r, 50));
    document.getElementById('comp').innerHTML = '';
    document.getElementById('sent').innerHTML = ''
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="big-0" src="' + bigThumbs[0] + '" alt="Image 1"></div>'
      + '</div></section>'
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <div data-testid="chat-composer-attachment"><img id="big-3" src="' + bigThumbs[3] + '" alt="Image 4"></div>'
      + '</div></section>';
  })()`);

  // big-0 (18 MiB) must have been evicted when 4 x 18 MiB exceeded 48 MiB cap
  await click('document.getElementById("big-0")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 28');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  // big-3 (18 MiB, newest) must remain cached and open 500x300 HD
  await click('document.getElementById("big-3")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 500');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  // dispose() must completely clear thumbHdStore so a fresh viewer instance does not inherit stale entries
  await evaluate(`(() => {
    window.__v495_lru.dispose();
    const v2 = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__v495_lru2 = v2;
    v2.start();
  })()`);
  await click('document.getElementById("big-3")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 28');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalLru()');
  await evaluate('window.__v495_lru2.dispose()');
});

test('Issue #495 (Chromium): multi-turn Layer 1 composer pre-indexing aligns trailing window (Turn 2 paste never maps to Turn 1 image)', { timeout: 40000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePngBytes(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    function bytesToDataUrl(u8) {
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return 'data:image/png;base64,' + btoa(bin);
    }

    const thumb1 = bytesToDataUrl(await makePngBytes(26, 18, '#1e293b'));
    const thumb2 = bytesToDataUrl(await makePngBytes(26, 18, '#3f3f46'));
    const hdFile1 = new File([await makePngBytes(380, 220, '#dc2626')], '', { type: 'image/png' });
    const hdFile2 = new File([await makePngBytes(540, 310, '#16a34a')], '', { type: 'image/png' });

    document.body.innerHTML = '<div data-testid="agent-input-box" id="comp"><input id="f-in" type="file"></div><div id="msgs"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__v495_mt = viewer;
    window.__modalMt = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    const feedFile = (file) => {
      const dt = new DataTransfer();
      dt.items.add(file);
      const inp = document.getElementById('f-in');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    };

    // Turn 1: unnamed clipboard file #1 (380x220), no Fiber inlineData -> composer pre-indexes thumb1 -> hdFile1
    feedFile(hdFile1);
    const c1 = document.createElement('div');
    c1.dataset.testid = 'input-attachment';
    c1.innerHTML = '<img src="' + thumb1 + '" alt="Image 1">';
    document.getElementById('comp').append(c1);
    await new Promise(r => setTimeout(r, 30));
    c1.remove();

    // Turn 2: unnamed clipboard file #2 (540x310), composer only shows 1 img (idxInScope=0) -> MUST map to hdFile2 (trailing window), NOT hdFile1!
    feedFile(hdFile2);
    const c2 = document.createElement('div');
    c2.dataset.testid = 'input-attachment';
    c2.innerHTML = '<img src="' + thumb2 + '" alt="Image 1">';
    document.getElementById('comp').append(c2);
    await new Promise(r => setTimeout(r, 30));
    c2.remove();

    // Send both turns as sent messages with empty Fiber inlineData & generic alt="Image 1"
    document.getElementById('msgs').innerHTML = ''
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll"><button aria-label="Image 1"><img id="turn1-img" src="' + thumb1 + '" alt="Image 1"></button></div></section>'
      + '<section data-testid="user-input-step"><div data-testid="user-message-media-scroll"><button aria-label="Image 1"><img id="turn2-img" src="' + thumb2 + '" alt="Image 1"></button></div></section>';
  })()`);

  await click('document.getElementById("turn1-img")');
  await waitFor('window.__modalMt()?.querySelector("dialog[open] img")?.naturalWidth === 380');
  await key('Escape');
  await waitFor('!window.__modalMt()');

  await click('document.getElementById("turn2-img")');
  await waitFor('window.__modalMt()?.querySelector("dialog[open] img")?.naturalWidth === 540');
  assert.equal(await evaluate('window.__modalMt().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalMt()');
  await evaluate('window.__v495_mt.dispose()');
});
