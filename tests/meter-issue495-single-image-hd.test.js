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

  await click('window.__modal495().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__reveals495.length === 1');
  assert.equal(await evaluate('window.__reveals495[0] === window.__stagedUri495'), true);
  await key('Escape');
  await waitFor('!window.__modal495()');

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

  await click('document.getElementById("img-match")');
  await waitFor('window.__modalL1()?.querySelector("dialog[open] img")?.naturalWidth === 480');
  assert.equal(await evaluate('window.__modalL1().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__l1Reads.length'), 0);
  await key('Escape');
  await waitFor('!window.__modalL1()');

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

  await click('document.getElementById("m-img-0")');
  await waitFor('window.__modalWwd()?.querySelector("dialog[open] img")?.naturalWidth === 420');
  await key('Escape');
  await waitFor('!window.__modalWwd()');

  await click('document.getElementById("m-img-1")');
  await waitFor('window.__modalWwd()?.querySelector("dialog[open] img")?.naturalWidth === 512');
  await key('Escape');
  await waitFor('!window.__modalWwd()');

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

  await click('document.getElementById("lru-old")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 24');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  await click('document.getElementById("lru-new")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 360');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalLru()');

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

  await click('document.getElementById("big-0")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 28');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await key('Escape');
  await waitFor('!window.__modalLru()');

  await click('document.getElementById("big-3")');
  await waitFor('window.__modalLru()?.querySelector("dialog[open] img")?.naturalWidth === 500');
  assert.equal(await evaluate('window.__modalLru().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalLru()');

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

test('Issue #495 follow-up (Chromium): real Antigravity 2.43 zh-CN/en/ja localized img[alt] & Ade button[aria-label] never reject thumbHdStore hit', { timeout: 45000 }, async t => {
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

    const thumbZh = bytesToDataUrl(await makePngBytes(32, 20, '#334155'));
    const thumbEn = bytesToDataUrl(await makePngBytes(32, 20, '#475569'));
    const thumbJa = bytesToDataUrl(await makePngBytes(32, 20, '#1e293b'));
    const hdZh = await makePngBytes(440, 260, '#2563eb');
    const hdEn = await makePngBytes(460, 270, '#059669');
    const hdJa = await makePngBytes(480, 280, '#d97706');

    const diskReads = [];
    document.body.innerHTML = '<div class="surface-composer" id="comp"></div><div id="msgs"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => { diskReads.push(path); return { ok: false, reason: 'file_not_found' }; }
    });
    window.__v495_loc = viewer;
    window.__locReads = diskReads;
    window.__modalLoc = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Mount real Antigravity 2.43 Ade composer cards:
    // - zh-CN: img[alt="图片附件"], button[aria-label="打开 image.png"], xde.props.item.description="image.png"
    // - en:    img[alt="Image attachment"], button[aria-label="Open diagram_en.png"], xde.props.item.description="diagram_en.png"
    // - ja:    unnamed screenshot xde.props.item.description=""
    const comp = document.getElementById('comp');
    function mountComposerItem(thumb, alt, btnAria, hdBytes, desc) {
      const card = document.createElement('div');
      card.dataset.testid = 'input-attachment';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.testid = 'input-attachment-open';
      btn.setAttribute('aria-label', btnAria);
      const img = document.createElement('img');
      img.src = thumb;
      img.alt = alt;
      const xdeFiber = {
        memoizedProps: {
          item: { description: desc, mimeType: 'image/png', payload: { case: 'inlineData', value: hdBytes } },
          category: 'image',
          src: thumb
        },
        return: null
      };
      const jiFiber = {
        memoizedProps: { src: () => thumb, originalFilePath: desc || '' },
        return: xdeFiber
      };
      img.__reactFiber$ade = { memoizedProps: {}, return: { memoizedProps: {}, return: jiFiber } };
      btn.append(img);
      card.append(btn);
      comp.append(card);
      return card;
    }

    const cZh = mountComposerItem(thumbZh, '图片附件', '打开 image.png', hdZh, 'image.png');
    const cEn = mountComposerItem(thumbEn, 'Image attachment', 'Open diagram_en.png', hdEn, 'diagram_en.png');
    const cJa = mountComposerItem(thumbJa, '画像添付ファイル', '画像添付ファイルを開く', hdJa, 'unnamed_shot.png');
    await new Promise(r => setTimeout(r, 40));
    cZh.remove(); cEn.remove(); cJa.remove();

    // Mount real Antigravity 2.43 Vwd sent messages with j5b wiped inlineData & deleted tempmediaStorage URIs:
    // - zh-CN: img[alt="用户上传的媒体 1"], button[aria-label="image.png"]
    // - en:    img[alt="User uploaded media 1"], button[aria-label="diagram_en.png"]
    // - ja:    img[alt="ユーザーがアップロードしたメディア 1"], button[aria-label="画像添付ファイル 1 を表示"], Vwd mediaItem.description=""
    const msgs = document.getElementById('msgs');
    function mountSentItem(id, thumb, alt, btnAria, desc) {
      const step = document.createElement('div');
      step.dataset.testid = 'user-input-step';
      step.innerHTML = '<div data-testid="user-message-media-scroll"><button type="button" aria-label="' + btnAria + '">'
        + '<img id="' + id + '" src="' + thumb + '" alt="' + alt + '" width="64" height="64">'
        + '</button></div>';
      msgs.append(step);
      const vwdFiber = {
        memoizedProps: {
          index: 0,
          mediaItem: {
            description: desc,
            mimeType: 'image/png',
            uri: 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_' + id + '.png',
            payload: { case: 'inlineData', value: new Uint8Array(0) }
          }
        },
        return: null
      };
      const jiFiber = {
        memoizedProps: {
          originalFilePath: desc || 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_' + id + '.png',
          src: () => '/static/artifacts/tempmediaStorage/media_' + id + '.png?csrf=abc'
        },
        return: vwdFiber
      };
      document.getElementById(id).__reactFiber$vwd = { memoizedProps: {}, return: jiFiber };
    }

    mountSentItem('sent-zh', thumbZh, '用户上传的媒体 1', 'image.png', 'image.png');
    mountSentItem('sent-en', thumbEn, 'User uploaded media 1', 'diagram_en.png', 'diagram_en.png');
    mountSentItem('sent-ja', thumbJa, 'ユーザーがアップロードしたメディア 1', '画像添付ファイル 1 を表示', '');
    await new Promise(r => setTimeout(r, 30));
  })()`);

  // 1) zh-CN: real "用户上传的媒体 1" alt must NOT poison thumbHdStore.lookup or override title
  await click('document.getElementById("sent-zh")');
  await waitFor('window.__modalLoc()?.querySelector("dialog[open] img")?.naturalWidth === 440');
  const zhRes = await evaluate(`(() => {
    const sr = window.__modalLoc();
    return {
      badge: sr.querySelector('[data-hd-badge]').dataset.hdBadge,
      title: sr.querySelector('header strong').textContent,
      reads: window.__locReads.length
    };
  })()`);
  assert.equal(zhRes.badge, 'hd');
  assert.equal(zhRes.title, 'image.png');
  assert.equal(zhRes.reads, 0);
  await key('Escape');
  await waitFor('!window.__modalLoc()');

  // 2) en: real "User uploaded media 1" alt must NOT poison thumbHdStore.lookup or override title
  await click('document.getElementById("sent-en")');
  await waitFor('window.__modalLoc()?.querySelector("dialog[open] img")?.naturalWidth === 460');
  const enRes = await evaluate(`(() => {
    const sr = window.__modalLoc();
    return {
      badge: sr.querySelector('[data-hd-badge]').dataset.hdBadge,
      title: sr.querySelector('header strong').textContent,
      reads: window.__locReads.length
    };
  })()`);
  assert.equal(enRes.badge, 'hd');
  assert.equal(enRes.title, 'diagram_en.png');
  assert.equal(enRes.reads, 0);
  await key('Escape');
  await waitFor('!window.__modalLoc()');

  // 3) ja (non-en/zh locale) with explicit empty mediaItem.description="" must NOT reject thumbHdStore hit
  await click('document.getElementById("sent-ja")');
  await waitFor('window.__modalLoc()?.querySelector("dialog[open] img")?.naturalWidth === 480');
  assert.equal(await evaluate('window.__modalLoc().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__locReads.length'), 0);
  await key('Escape');
  await waitFor('!window.__modalLoc()');
  await evaluate('window.__v495_loc.dispose()');
});

test('Issue #495 follow-up (Chromium): React 18 double-buffered alternate Fiber & bailout boundary resolve live .user_uploaded URI instead of stale Render-1 tempmediaStorage', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePngBase64(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength };
    }
    const thumb = await makePngBase64(32, 20, '#334155');
    const hdDirect = await makePngBase64(460, 280, '#2563eb');
    const hdBailout = await makePngBase64(500, 300, '#7c3aed');
    const thumbUrl = 'data:image/png;base64,' + thumb.b64;

    const staleUri1 = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_1.png';
    const liveUri1 = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-1/.user_uploaded/media_1.png';
    const staleUri2 = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_2.png';
    const liveUri2 = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-1/.user_uploaded/media_2.png';

    const readLog = [];
    document.body.innerHTML = ''
      + '<div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="shot1.png"><img id="db-img-1" src="' + thumbUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  <button aria-label="shot2.png"><img id="db-img-2" src="' + thumbUrl + '" alt="用户上传的媒体 2" width="64" height="64"></button>'
      + '</div></div>';

    // Case 1: Full double-buffered tree (React 18 keeps img.__reactFiber$ pointing to Render-1 Fiber A,
    // while HostRoot.stateNode.current has swapped to Render-2 Fiber B with committed .user_uploaded URI).
    const fiberRoot1 = { current: null };
    const rootA1 = { tag: 3, stateNode: fiberRoot1, return: null, child: null, sibling: null, alternate: null };
    const rootB1 = { tag: 3, stateNode: fiberRoot1, return: null, child: null, sibling: null, alternate: rootA1 };
    rootA1.alternate = rootB1;
    fiberRoot1.current = rootB1; // Render 2 is committed live!

    const vwdA1 = {
      tag: 0, return: rootA1, sibling: null,
      memoizedProps: { mediaItem: { description: 'shot1.png', mimeType: 'image/png', uri: staleUri1, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    const vwdB1 = {
      tag: 0, return: rootB1, sibling: null, alternate: vwdA1,
      memoizedProps: { mediaItem: { description: 'shot1.png', mimeType: 'image/png', uri: liveUri1, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    vwdA1.alternate = vwdB1;
    rootA1.child = vwdA1;
    rootB1.child = vwdB1;

    const imgA1 = { tag: 5, return: vwdA1, child: null, sibling: null, memoizedProps: { src: thumbUrl } };
    const imgB1 = { tag: 5, return: vwdB1, child: null, sibling: null, alternate: imgA1, memoizedProps: { src: thumbUrl } };
    imgA1.alternate = imgB1;
    vwdA1.child = imgA1;
    vwdB1.child = imgB1;
    // React 18 only writes __reactFiber$ on mount -> stays on imgA1!
    document.getElementById('db-img-1').__reactFiber$r18 = imgA1;

    // Case 2: Bailout boundary — imgA2 was reused without cloning (no alternate, imgA2.return stays on stale vwdA2),
    // while vwdA2.alternate === vwdB2 is committed on HostRoot_B with liveUri2.
    const fiberRoot2 = { current: null };
    const rootA2 = { tag: 3, stateNode: fiberRoot2, return: null, child: null, sibling: null, alternate: null };
    const rootB2 = { tag: 3, stateNode: fiberRoot2, return: null, child: null, sibling: null, alternate: rootA2 };
    rootA2.alternate = rootB2;
    fiberRoot2.current = rootB2;

    const vwdA2 = {
      tag: 0, return: rootA2, sibling: null,
      memoizedProps: { mediaItem: { description: 'shot2.png', mimeType: 'image/png', uri: staleUri2, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    const vwdB2 = {
      tag: 0, return: rootB2, sibling: null, alternate: vwdA2,
      memoizedProps: { mediaItem: { description: 'shot2.png', mimeType: 'image/png', uri: liveUri2, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    vwdA2.alternate = vwdB2;
    rootA2.child = vwdA2;
    rootB2.child = vwdB2;

    const imgShared2 = { tag: 5, return: vwdA2, child: null, sibling: null, alternate: null, memoizedProps: { src: thumbUrl } };
    vwdA2.child = imgShared2;
    vwdB2.child = imgShared2;
    document.getElementById('db-img-2').__reactFiber$r18 = imgShared2;

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        readLog.push(path);
        if (path === liveUri1) return { ok: true, kind: 'image', mime: 'image/png', base64: hdDirect.b64, bytes: hdDirect.bytes, uri: liveUri1 };
        if (path === liveUri2) return { ok: true, kind: 'image', mime: 'image/png', base64: hdBailout.b64, bytes: hdBailout.bytes, uri: liveUri2 };
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__v495_db = viewer;
    window.__dbReads = readLog;
    window.__modalDb = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();
  })()`);

  // Case 1: Full alternate swap resolves liveUri1 (460x280) directly without touching staleUri1
  await click('document.getElementById("db-img-1")');
  await waitFor('window.__modalDb()?.querySelector("dialog[open] img")?.naturalWidth === 460');
  assert.equal(await evaluate('window.__modalDb().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.deepEqual(await evaluate('window.__dbReads'), ['file:///C:/Users/demo/.gemini/antigravity/brain/cid-1/.user_uploaded/media_1.png']);
  await key('Escape');
  await waitFor('!window.__modalDb()');

  // Case 2: Bailout boundary snaps from stale vwdA2 to live vwdB2 and opens 500x300 HD
  await click('document.getElementById("db-img-2")');
  await waitFor('window.__modalDb()?.querySelector("dialog[open] img")?.naturalWidth === 500');
  assert.equal(await evaluate('window.__modalDb().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__dbReads[1]'), 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-1/.user_uploaded/media_2.png');
  await key('Escape');
  await waitFor('!window.__modalDb()');
  await evaluate('window.__v495_db.dispose()');
});

test('Issue #495 follow-up (Chromium): .tempmediaStorage -> .user_uploaded sibling fallback, clipboardData.items paste capture, and committed .user_uploaded image.png isolation', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { u8, b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }

    const thumb1 = await makePng(30, 18, '#334155');
    const thumb2 = await makePng(30, 18, '#475569');
    const thumb3 = await makePng(30, 18, '#1e293b');
    const hdMigrated = await makePng(480, 260, '#0284c7');
    const hdPasted = await makePng(520, 300, '#16a34a');
    const hdOldTurn = await makePng(360, 200, '#dc2626');

    const tempUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-9/.tempmediaStorage/media_hash99.png';
    const migratedUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-9/.user_uploaded/media_hash99.png';
    const oldTurnUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-9/.user_uploaded/media_turn1.png';

    const reveals = [];
    const readPaths = [];
    document.body.innerHTML = ''
      + '<div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="migrated.png"><img id="mig-img" src="' + thumb1.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '</div></div>'
      + '<div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="clipboard_item.png"><img id="paste-img" src="' + thumb2.dataUrl + '" alt="User uploaded media 1" width="64" height="64"></button>'
      + '</div></div>'
      + '<div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="image.png"><img id="old-clip-img" src="' + thumb3.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '</div></div>';

    document.getElementById('mig-img').__reactFiber$m = {
      memoizedProps: { mediaItem: { description: 'migrated.png', mimeType: 'image/png', uri: tempUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('paste-img').__reactFiber$p = {
      memoizedProps: { mediaItem: { description: 'clipboard_item.png', mimeType: 'image/png', uri: 'file:///tmp/gone_paste.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('old-clip-img').__reactFiber$o = {
      memoizedProps: { mediaItem: { description: 'image.png', mimeType: 'image/png', uri: oldTurnUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        readPaths.push(path);
        if (path === migratedUri) return { ok: true, kind: 'image', mime: 'image/png', base64: hdMigrated.b64, bytes: hdMigrated.bytes, uri: migratedUri };
        if (path === oldTurnUri) return { ok: true, kind: 'image', mime: 'image/png', base64: hdOldTurn.b64, bytes: hdOldTurn.bytes, uri: oldTurnUri };
        return { ok: false, reason: 'file_not_found' };
      },
      revealFile: async p => { reveals.push(p); return { ok: true }; }
    });
    window.__v495_fb = viewer;
    window.__fbReveals = reveals;
    window.__fbReads = readPaths;
    window.__modalFb = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Dispatch synthetic paste events where clipboardData.files is EMPTY and files are only in clipboardData.items
    const pasteFile1 = new File([hdPasted.u8], 'clipboard_item.png', { type: 'image/png' });
    const pasteEv1 = new Event('paste', { bubbles: true });
    Object.defineProperty(pasteEv1, 'clipboardData', {
      value: { files: [], items: [{ kind: 'file', getAsFile: () => pasteFile1 }] }
    });
    document.dispatchEvent(pasteEv1);

    // Also capture a newer clipboard "image.png" (520x300) into capturedList; must NOT hijack Turn 1's committed .user_uploaded/media_turn1.png (360x200)!
    const newerClip = new File([hdPasted.u8], 'image.png', { type: 'image/png' });
    const pasteEv2 = new Event('paste', { bubbles: true });
    Object.defineProperty(pasteEv2, 'clipboardData', {
      value: { files: [], items: [{ kind: 'file', getAsFile: () => newerClip }] }
    });
    document.dispatchEvent(pasteEv2);
  })()`);

  // 1) .tempmediaStorage ENOENT automatically retries sibling .user_uploaded and opens 480x260 HD + reveals migrated URI
  await click('document.getElementById("mig-img")');
  await waitFor('window.__modalFb()?.querySelector("dialog[open] img")?.naturalWidth === 480');
  assert.equal(await evaluate('window.__modalFb().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await click('window.__modalFb().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__fbReveals.length === 1');
  assert.equal(await evaluate('window.__fbReveals[0]'), 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-9/.user_uploaded/media_hash99.png');
  await key('Escape');
  await waitFor('!window.__modalFb()');

  // 2) Paste event exposing file only via clipboardData.items resolves 520x300 HD in 0ms
  await click('document.getElementById("paste-img")');
  await waitFor('window.__modalFb()?.querySelector("dialog[open] img")?.naturalWidth === 520');
  assert.equal(await evaluate('window.__modalFb().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalFb()');

  // 3) Committed .user_uploaded image.png from an older turn is NOT hijacked by newer turn's clipboard image.png
  await click('document.getElementById("old-clip-img")');
  await waitFor('window.__modalFb()?.querySelector("dialog[open] img")?.naturalWidth === 360');
  assert.equal(await evaluate('window.__modalFb().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalFb()');
  await evaluate('window.__v495_fb.dispose()');
});

test('Issue #495 review (Chromium): real top-level brain/tempmediaStorage (no dot) & <cid>/tempmediaStorage migrate to <cid>/.user_uploaded via cascadeId and reject traversal IDs', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }

    const thumb = await makePng(30, 18, '#334155');
    const hdTop = await makePng(470, 270, '#0ea5e9');
    const hdCidNoDot = await makePng(490, 280, '#22c55e');

    const cid = '002d292d-4aef-46b0-84a6-16883d1ac296';
    const topStagedUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_1797787861512_cb14a5f8.png';
    const topMigratedUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/media_1797787861512_cb14a5f8.png';
    const cidNoDotStaged = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-nodot/tempmediaStorage/media_nodot.png';
    const cidNoDotMigrated = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-nodot/.user_uploaded/media_nodot.png';
    const evilStaged = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_evil.png';

    const readPaths = [];
    const reveals = [];
    document.body.innerHTML = ''
      + '<div data-testid="conversation-view" data-cascade-id="' + cid + '">'
      + '  <div data-testid="user-input-step" id="step-top"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="top_staged.png"><img id="top-img" src="' + thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-nodot"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="nodot.png"><img id="nodot-img" src="' + thumb.dataUrl + '" alt="User uploaded media 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>'
      + '<div data-testid="user-input-step" id="step-evil" data-cascade-id="../escape"><div data-testid="user-message-media-scroll">'
      + '  <button aria-label="evil.png"><img id="evil-img" src="' + thumb.dataUrl + '" alt="User uploaded media 1" width="64" height="64"></button>'
      + '</div></div>';

    document.getElementById('top-img').__reactFiber$top = {
      memoizedProps: { mediaItem: { description: 'top_staged.png', mimeType: 'image/png', uri: topStagedUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: { memoizedProps: { cascadeId: cid }, return: null }
    };
    document.getElementById('nodot-img').__reactFiber$nd = {
      memoizedProps: { mediaItem: { description: 'nodot.png', mimeType: 'image/png', uri: cidNoDotStaged, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('evil-img').__reactFiber$ev = {
      memoizedProps: { mediaItem: { description: 'evil.png', mimeType: 'image/png', uri: evilStaged, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: { memoizedProps: { cascadeId: '../escape' }, return: null }
    };

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        readPaths.push(path);
        if (path === topMigratedUri) return { ok: true, kind: 'image', mime: 'image/png', base64: hdTop.b64, bytes: hdTop.bytes, uri: topMigratedUri };
        if (path === cidNoDotMigrated) return { ok: true, kind: 'image', mime: 'image/png', base64: hdCidNoDot.b64, bytes: hdCidNoDot.bytes, uri: cidNoDotMigrated };
        return { ok: false, reason: 'file_not_found' };
      },
      revealFile: async p => { reveals.push(p); return { ok: true }; }
    });
    window.__vRev1 = viewer;
    window.__rev1Reads = readPaths;
    window.__rev1Reveals = reveals;
    window.__modalRev1 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();
  })()`);

  // 1) Top-level brain/tempmediaStorage/<file> (real Antigravity 2.43 path) retries brain/<cid>/.user_uploaded/<file>
  await click('document.getElementById("top-img")');
  await waitFor('window.__modalRev1()?.querySelector("dialog[open] img")?.naturalWidth === 470');
  assert.equal(await evaluate('window.__modalRev1().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await click('window.__modalRev1().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__rev1Reveals.length === 1');
  assert.equal(await evaluate('window.__rev1Reveals[0]'), 'file:///C:/Users/demo/.gemini/antigravity/brain/002d292d-4aef-46b0-84a6-16883d1ac296/.user_uploaded/media_1797787861512_cb14a5f8.png');
  await key('Escape');
  await waitFor('!window.__modalRev1()');

  // 2) <cid>/tempmediaStorage/<file> (without leading dot) retries <cid>/.user_uploaded/<file>
  await click('document.getElementById("nodot-img")');
  await waitFor('window.__modalRev1()?.querySelector("dialog[open] img")?.naturalWidth === 490');
  assert.equal(await evaluate('window.__modalRev1().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev1()');

  // 3) Traversal cascadeId "../escape" MUST be ignored (no traversal readMedia attempt)
  await click('document.getElementById("evil-img")');
  await waitFor('window.__modalRev1()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  const reads = await evaluate('window.__rev1Reads');
  assert.equal(reads.some(p => p.includes('escape')), false, 'must never construct migration path from traversal cascadeId');
  await key('Escape');
  await waitFor('!window.__modalRev1()');
  await evaluate('window.__vRev1.dispose()');
});

test('Issue #495 review (Chromium): filenames starting with 预览/查看/打开/Open are never mangled & renamed re-attach preserves Turn 1 thumbHdStore cache', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { u8, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }

    const thumbZh = await makePng(30, 18, '#334155');
    const thumbEn = await makePng(30, 18, '#475569');
    const thumbSame = await makePng(30, 18, '#1e293b');
    const hdZh = await makePng(430, 250, '#2563eb');
    const hdEn = await makePng(450, 260, '#059669');
    const hdSame = await makePng(470, 270, '#7c3aed');

    document.body.innerHTML = '<div class="surface-composer" id="comp"></div><div id="msgs"></div>';
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__vRev2 = viewer;
    window.__modalRev2 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    const comp = document.getElementById('comp');
    function mountComp(thumb, btnAria, hdU8, desc) {
      const card = document.createElement('div');
      card.dataset.testid = 'input-attachment';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.testid = 'input-attachment-open';
      btn.setAttribute('aria-label', btnAria);
      const img = document.createElement('img');
      img.src = thumb;
      img.alt = '图片附件';
      img.__reactFiber$c = {
        memoizedProps: { item: { description: desc, mimeType: 'image/png', payload: { case: 'inlineData', value: hdU8 } } },
        return: null
      };
      btn.append(img);
      card.append(btn);
      comp.append(card);
      return card;
    }

    // 1) Chinese verb-prefixed filename "预览图.png" + English "Open Source.png"
    const c1 = mountComp(thumbZh.dataUrl, '打开 预览图.png', hdZh.u8, '预览图.png');
    const c2 = mountComp(thumbEn.dataUrl, 'Open Open Source.png', hdEn.u8, 'Open Source.png');
    // 2) Same pixel thumbnail sent first as "design_v1.png", later re-attached as "design_final.png"
    const c3a = mountComp(thumbSame.dataUrl, '打开 design_v1.png', hdSame.u8, 'design_v1.png');
    await new Promise(r => setTimeout(r, 35));
    c1.remove(); c2.remove(); c3a.remove();

    const c3b = mountComp(thumbSame.dataUrl, '打开 design_final.png', hdSame.u8, 'design_final.png');
    await new Promise(r => setTimeout(r, 35));
    c3b.remove();

    const msgs = document.getElementById('msgs');
    function mountSent(id, thumb, desc, alt) {
      const step = document.createElement('div');
      step.dataset.testid = 'user-input-step';
      step.innerHTML = '<div data-testid="user-message-media-scroll"><button type="button" aria-label="' + desc + '">'
        + '<img id="' + id + '" src="' + thumb + '" alt="' + alt + '" width="64" height="64"></button></div>';
      msgs.append(step);
      document.getElementById(id).__reactFiber$s = {
        memoizedProps: { mediaItem: { description: desc, mimeType: 'image/png', uri: 'file:///tmp/gone_' + id + '.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
        return: null
      };
    }

    mountSent('sent-zh-verb', thumbZh.dataUrl, '预览图.png', '用户上传的媒体 1');
    mountSent('sent-en-verb', thumbEn.dataUrl, 'Open Source.png', 'User uploaded media 1');
    mountSent('sent-v1', thumbSame.dataUrl, 'design_v1.png', '用户上传的媒体 1');
    mountSent('sent-v2', thumbSame.dataUrl, 'design_final.png', '用户上传的媒体 1');

    // Also test pure Layer 1 (no composer inlineData): "预览.png" & "查看日志.png" must NOT be mangled into ".png" / "日志.png"
    const l1Thumb = await makePng(30, 18, '#0f172a');
    const l1Hd = await makePng(440, 255, '#f59e0b');
    const picker = document.createElement('input');
    picker.type = 'file';
    document.body.append(picker);
    const dt = new DataTransfer();
    dt.items.add(new File([l1Hd.u8], '预览.png', { type: 'image/png' }));
    picker.files = dt.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    mountSent('sent-l1-verb', l1Thumb.dataUrl, '预览.png', '用户上传的媒体 1');
    await new Promise(r => setTimeout(r, 30));
  })()`);

  // 1) "预览图.png" opens 430x250 HD with exact uncorrupted title "预览图.png" (not "图.png"!)
  await click('document.getElementById("sent-zh-verb")');
  await waitFor('window.__modalRev2()?.querySelector("dialog[open] img")?.naturalWidth === 430');
  assert.equal(await evaluate('window.__modalRev2().querySelector("header strong").textContent'), '预览图.png');
  await key('Escape');
  await waitFor('!window.__modalRev2()');

  // 2) "Open Source.png" opens 450x260 HD with exact uncorrupted title "Open Source.png" (not "Source.png"!)
  await click('document.getElementById("sent-en-verb")');
  await waitFor('window.__modalRev2()?.querySelector("dialog[open] img")?.naturalWidth === 450');
  assert.equal(await evaluate('window.__modalRev2().querySelector("header strong").textContent'), 'Open Source.png');
  await key('Escape');
  await waitFor('!window.__modalRev2()');

  // 3) Pure Layer 1 "预览.png" resolves 440x255 HD with exact title "预览.png" (NOT ".png"!)
  await click('document.getElementById("sent-l1-verb")');
  await waitFor('window.__modalRev2()?.querySelector("dialog[open] img")?.naturalWidth === 440');
  assert.equal(await evaluate('window.__modalRev2().querySelector("header strong").textContent'), '预览.png');
  await key('Escape');
  await waitFor('!window.__modalRev2()');

  // 4) Turn 1 ("design_v1.png") STILL hits thumbHdStore HD even after Turn 2 re-attached identical image as "design_final.png",
  //    AND each turn displays its own exact title!
  await click('document.getElementById("sent-v1")');
  await waitFor('window.__modalRev2()?.querySelector("dialog[open] img")?.naturalWidth === 470');
  assert.equal(await evaluate('window.__modalRev2().querySelector("header strong").textContent'), 'design_v1.png');
  await key('Escape');
  await waitFor('!window.__modalRev2()');

  await click('document.getElementById("sent-v2")');
  await waitFor('window.__modalRev2()?.querySelector("dialog[open] img")?.naturalWidth === 470');
  assert.equal(await evaluate('window.__modalRev2().querySelector("header strong").textContent'), 'design_final.png');
  await key('Escape');
  await waitFor('!window.__modalRev2()');
  await evaluate('window.__vRev2.dispose()');
});

test('Issue #495 review (Chromium): queued-message kfe chips inside .surface-composer stay isolated from Ade composer attachments & never shift Layer 1 index', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { u8, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }

    const qThumb = await makePng(24, 16, '#334155');
    const cThumb = await makePng(24, 16, '#475569');
    const qHd = await makePng(410, 230, '#e11d48');
    const cHd = await makePng(530, 310, '#16a34a');

    window.__qSendNowClicks = 0;
    document.body.innerHTML = ''
      + '<div class="surface-composer" id="comp-shell">'
      + '  <div data-queued-msg-id="q-1" id="queued-row">'
      + '    <button id="kfe-btn" type="button" aria-label="查看“queued_shot.png”" style="padding:10px;display:inline-flex">'
      + '      <img id="kfe-img" src="' + qThumb.dataUrl + '" alt="图片" width="24" height="24">'
      + '    </button>'
      + '    <button id="q-send-now" type="button" aria-label="Send now">Send</button>'
      + '  </div>'
      + '  <div class="surface-composer-card" id="comp-card-wrap">'
      + '    <input id="comp-file-input" type="file">'
      + '  </div>'
      + '</div>';
    document.getElementById('q-send-now').addEventListener('click', () => { window.__qSendNowClicks += 1; });

    document.getElementById('kfe-img').__reactFiber$kfe = {
      memoizedProps: { mediaItem: { description: 'queued_shot.png', mimeType: 'image/png', payload: { case: 'inlineData', value: qHd.u8 } } },
      return: null
    };

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async () => ({ ok: false, reason: 'file_not_found' })
    });
    window.__vRev3 = viewer;
    window.__modalRev3 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Capture 1 unnamed image file for composer (no Fiber inlineData) -> must NOT get shifted by preceding kfe-img!
    const dt = new DataTransfer();
    dt.items.add(new File([cHd.u8], '', { type: 'image/png' }));
    const inp = document.getElementById('comp-file-input');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));

    const adeCard = document.createElement('div');
    adeCard.dataset.testid = 'input-attachment';
    adeCard.innerHTML = '<button data-testid="input-attachment-open" aria-label="打开 图片附件"><img id="ade-only-img" src="' + cThumb.dataUrl + '" alt="图片附件" width="32" height="32"></button>';
    document.getElementById('comp-card-wrap').append(adeCard);
    await new Promise(r => setTimeout(r, 40));
  })()`);

  // 1) Clicking kfe <button> edge padding opens 410x230 HD scoped strictly to queued msg (1 / 1, NOT 1 / 2!)
  const kfeEdge = await evaluate(`(() => {
    const r = document.getElementById('kfe-btn').getBoundingClientRect();
    return { x: Math.round(r.left + 3), y: Math.round(r.top + 3) };
  })()`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x: kfeEdge.x, y: kfeEdge.y, button: 'left', clickCount: 1 });
  }
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 410');
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-progress]").textContent'), '1 / 1');
  assert.equal(await evaluate('window.__modalRev3().querySelector("header strong").textContent'), 'queued_shot.png');
  await key('Escape');
  await waitFor('!window.__modalRev3()');

  // 2) Queued-message action button ("Send now") is NEVER hijacked
  await click('document.getElementById("q-send-now")');
  assert.equal(await evaluate('window.__qSendNowClicks === 1 && !window.__modalRev3()'), true);

  // 3) Clicking Ade composer attachment opens its own 530x310 HD (not shifted by kfe-img) and is strictly 1 / 1
  await click('document.getElementById("ade-only-img")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 530');
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-progress]").textContent'), '1 / 1');
  await key('Escape');
  await waitFor('!window.__modalRev3()');
  await evaluate('window.__vRev3.dispose()');
});

test('Issue #495 review (Chromium): same-origin /static/artifacts/ HD fallback (with temp->user_uploaded retry), Wwd ancestor list isolation, and React 18 Render-3 bailout on >600-hop Fiber tree', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  // Build real PNG payloads via browser canvas, then serve one on a real same-origin HTTP server
  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumb: await makePng(28, 18, '#334155'),
      hdArtifact: await makePng(460, 260, '#0284c7'),
      hdDeepR3: await makePng(510, 290, '#9333ea')
    };
  })()`);

  const artCid = 'cid-art-77';
  const hdArtifactBuf = Buffer.from(pngs.hdArtifact.b64, 'base64');
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body></body></html>');
      return;
    }
    if (req.url === '/static/artifacts/' + artCid + '/.user_uploaded/media_art.png?csrf=tok') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(hdArtifactBuf);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/';
  await page.cdp.send('Page.navigate', { url: baseUrl });
  await waitFor('document.readyState === "complete" && location.href.startsWith(' + JSON.stringify(baseUrl) + ')');
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const thumbUrl = ${JSON.stringify(pngs.thumb.dataUrl)};
    const hdDeepB64 = ${JSON.stringify(pngs.hdDeepR3.b64)};
    const hdDeepBytes = ${JSON.stringify(pngs.hdDeepR3.bytes)};
    const artCid = ${JSON.stringify(artCid)};
    const staleDeepUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_deep.png';
    const liveDeepUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/cid-deep/.user_uploaded/media_deep.png';

    document.body.innerHTML = ''
      + '<div data-testid="conversation-view" data-cascade-id="' + artCid + '">'
      + '  <div data-testid="user-input-step" id="s-art"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="art_fallback.png"><img id="art-img" src="' + thumbUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="s-mix"><div data-testid="user-message-media-scroll">'
      + '    <button data-testid="user-message-document-chip" aria-label="clip.mp4"><span>clip.mp4</span></button>'
      + '    <button aria-label="only_photo.png"><img id="mix-img" src="' + thumbUrl + '" alt="用户上传的媒体 2" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="s-deep"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="deep_r3.png"><img id="deep-img" src="' + thumbUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    // 1) Artifact fallback when readMedia is disabled/unavailable: JI.src() points to tempmediaStorage (404),
    //    auto-retries migrated /static/artifacts/<cid>/.user_uploaded/media_art.png?csrf=tok (200 OK, 460x260)!
    document.getElementById('art-img').__reactFiber$art = {
      memoizedProps: { src: () => '/static/artifacts/tempmediaStorage/media_art.png?csrf=tok' },
      return: {
        memoizedProps: {
          mediaItem: {
            description: 'art_fallback.png',
            mimeType: 'image/png',
            uri: 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_art.png',
            payload: { case: 'inlineData', value: new Uint8Array(0) }
          }
        },
        return: null
      }
    };

    // 2) Mixed Wwd media=[video (no <img>), image (<img>)]: scrollImgs index is 0, while Wwd.props.media[0] is a VIDEO!
    //    Once Vwd's per-item mediaItem is read, ancestor Wwd.props.media[0] MUST NOT contaminate mix-img into a video!
    const fakeMp4 = new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const wwdMixFiber = {
      memoizedProps: {
        media: [
          { description: 'clip.mp4', mimeType: 'video/mp4', payload: { case: 'inlineData', value: fakeMp4 } },
          { description: 'only_photo.png', mimeType: 'image/png', uri: liveDeepUri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
        ]
      },
      return: null
    };
    document.getElementById('mix-img').__reactFiber$mix = {
      memoizedProps: {
        index: 1,
        mediaItem: { description: 'only_photo.png', mimeType: 'image/png', uri: liveDeepUri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
      },
      return: wwdMixFiber
    };

    // 3) Deep 620-level React 18 double-buffered tree (exceeds old 512 guard) with Render 1 -> Render 2 -> Render 3 bailout
    const fiberRoot = { current: null };
    const rootA = { tag: 3, stateNode: fiberRoot, return: null, child: null, sibling: null, alternate: null };
    const rootB = { tag: 3, stateNode: fiberRoot, return: null, child: null, sibling: null, alternate: rootA };
    rootA.alternate = rootB;
    fiberRoot.current = rootB; // Render 2/3 live on B
    let curA = rootA;
    let curB = rootB;
    for (let i = 0; i < 620; i++) {
      const nextA = { tag: 0, return: curA, child: null, sibling: null, alternate: null, memoizedProps: {} };
      const nextB = { tag: 0, return: curB, child: null, sibling: null, alternate: nextA, memoizedProps: {} };
      nextA.alternate = nextB;
      curA.child = nextA;
      curB.child = nextB;
      curA = nextA;
      curB = nextB;
    }
    const vwdA = {
      tag: 0, return: curA, child: null, sibling: null, alternate: null,
      memoizedProps: { mediaItem: { description: 'deep_r3.png', mimeType: 'image/png', uri: staleDeepUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    const vwdB = {
      tag: 0, return: curB, child: null, sibling: null, alternate: vwdA,
      memoizedProps: { mediaItem: { description: 'deep_r3.png', mimeType: 'image/png', uri: liveDeepUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    vwdA.alternate = vwdB;
    curA.child = vwdA;
    curB.child = vwdB;
    const imgA = { tag: 5, return: vwdA, child: null, sibling: null, alternate: null, memoizedProps: { src: thumbUrl } };
    const imgB = { tag: 5, return: vwdB, child: null, sibling: null, alternate: imgA, memoizedProps: { src: thumbUrl } };
    imgA.alternate = imgB;
    vwdA.child = imgA;
    vwdB.child = imgB;
    document.getElementById('deep-img').__reactFiber$deep = imgA;

    window.__canRead = false;
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      canReadFiles: () => window.__canRead,
      readMedia: async ({ path }) => {
        if (path === liveDeepUri) return { ok: true, kind: 'image', mime: 'image/png', base64: hdDeepB64, bytes: hdDeepBytes, uri: liveDeepUri };
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__vRev4 = viewer;
    window.__modalRev4 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();
  })()`);

  // 1) canReadFiles() === false -> uses same-origin /static/artifacts/ (migrates tempmediaStorage -> <cid>/.user_uploaded on 404) -> 460x260 HD!
  await click('document.getElementById("art-img")');
  await waitFor('window.__modalRev4()?.querySelector("dialog[open] img")?.naturalWidth === 460');
  assert.equal(await evaluate('window.__modalRev4().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev4()');

  // Enable disk readMedia for cases 2 & 3
  await evaluate('window.__canRead = true');

  // 2) Mixed Wwd [video-chip, photo-img]: mix-img stays an IMAGE (510x290 HD) and is NOT hijacked into a <video>
  await click('document.getElementById("mix-img")');
  await waitFor('window.__modalRev4()?.querySelector("dialog[open] img")?.naturalWidth === 510');
  assert.equal(await evaluate('Boolean(window.__modalRev4().querySelector("video"))'), false, 'photo must not be contaminated by ancestor Wwd.props.media[0] video');
  await key('Escape');
  await waitFor('!window.__modalRev4()');

  // 3) Deep 620-level React 18 alternate tree resolves liveDeepUri (510x290 HD) instead of bailing at 512 onto staleDeepUri
  await click('document.getElementById("deep-img")');
  await waitFor('window.__modalRev4()?.querySelector("dialog[open] img")?.naturalWidth === 510');
  assert.equal(await evaluate('window.__modalRev4().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev4()');
  await evaluate('window.__vRev4.dispose()');
});

test('Issue #495 review2 (Chromium): dead memory-source onerror recovers via disk HD (+ migration) & same-origin artifact fallback, invalidates dead cache, and never persists host blob: URLs in thumbHdStore', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumbA: await makePng(30, 18, '#334155'),
      thumbB: await makePng(30, 18, '#475569'),
      thumbC: await makePng(30, 18, '#1e293b'),
      thumbD: await makePng(30, 18, '#0f172a'),
      hdDisk: await makePng(510, 290, '#2563eb'),
      hdArt: await makePng(475, 265, '#059669'),
      hdNoCache: await makePng(460, 260, '#7c3aed'),
      hdCachedFallback: await makePng(440, 250, '#d97706')
    };
  })()`);

  const fullCid = '11223344-5566-4777-8888-99aabbccddee';
  const hdArtBuf = Buffer.from(pngs.hdArt.b64, 'base64');
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body></body></html>');
      return;
    }
    if (req.url === '/static/artifacts/' + fullCid + '/.user_uploaded/media_art_mem.png?csrf=t1') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(hdArtBuf);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/';
  await page.cdp.send('Page.navigate', { url: baseUrl });
  await waitFor('document.readyState === "complete" && location.href.startsWith(' + JSON.stringify(baseUrl) + ')');
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const pngs = ${JSON.stringify(pngs)};
    const cid = ${JSON.stringify(fullCid)};

    // Create host-owned blob: URLs and revoke them to simulate yde/OL/LNb revoking blobs after send
    const tmpBlob1 = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const hostBlobForComposer = URL.createObjectURL(tmpBlob1);
    const deadBlob1 = URL.createObjectURL(new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' }));
    const deadBlob2 = URL.createObjectURL(new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' }));
    URL.revokeObjectURL(deadBlob1);
    URL.revokeObjectURL(deadBlob2);

    const stagedDiskUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_mem_err.png';
    const migratedDiskUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/media_mem_err.png';
    const noCacheDiskUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/host_blob_not_cached.png';
    const deadCacheDiskUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/dead_cache_recovery.png';

    const readPaths = [];
    const reveals = [];
    document.body.innerHTML = ''
      + '<div class="surface-composer" id="comp"></div>'
      + '<div data-testid="conversation-view" data-cascade-id="' + cid + '" id="conv"></div>';

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        readPaths.push(path);
        if (path === migratedDiskUri) return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdDisk.b64, bytes: pngs.hdDisk.bytes, uri: migratedDiskUri };
        if (path === noCacheDiskUri) return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdNoCache.b64, bytes: pngs.hdNoCache.bytes, uri: noCacheDiskUri };
        if (path === deadCacheDiskUri) return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdCachedFallback.b64, bytes: pngs.hdCachedFallback.bytes, uri: deadCacheDiskUri };
        return { ok: false, reason: 'file_not_found' };
      },
      revealFile: async p => { reveals.push(p); return { ok: true }; }
    });
    window.__vMem = viewer;
    window.__memReads = readPaths;
    window.__memReveals = reveals;
    window.__modalMem = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();

    // Case 1: Mount composer attachment with host-owned blob: URL, let pre-indexer run, then revoke and send!
    const compCard = document.createElement('div');
    compCard.dataset.testid = 'input-attachment';
    compCard.innerHTML = '<button data-testid="input-attachment-open" aria-label="Open host_blob.png"><img id="comp-blob-img" src="' + pngs.thumbA.dataUrl + '" alt="图片附件"></button>';
    document.getElementById('comp').append(compCard);
    document.getElementById('comp-blob-img').__reactFiber$cb = {
      memoizedProps: { name: 'host_blob.png', src: () => hostBlobForComposer },
      return: null
    };
    await new Promise(r => setTimeout(r, 35));
    // Also mount a composer attachment with a broken data:image/ URL (which IS cacheable) to test dead-cache invalidation
    const compBadCard = document.createElement('div');
    compBadCard.dataset.testid = 'input-attachment';
    compBadCard.innerHTML = '<button data-testid="input-attachment-open" aria-label="Open dead_cache.png"><img id="comp-bad-img" src="' + pngs.thumbD.dataUrl + '" alt="图片附件"></button>';
    document.getElementById('comp').append(compBadCard);
    document.getElementById('comp-bad-img').__reactFiber$cbd = {
      memoizedProps: { name: 'dead_cache.png', src: () => 'data:image/png;base64,NOT_VALID_PNG_DATA' },
      return: null
    };
    await new Promise(r => setTimeout(r, 35));
    compCard.remove();
    compBadCard.remove();
    URL.revokeObjectURL(hostBlobForComposer);

    const conv = document.getElementById('conv');
    function mountSent(id, thumb, desc, fiber) {
      const step = document.createElement('div');
      step.dataset.testid = 'user-input-step';
      step.innerHTML = '<div data-testid="user-message-media-scroll"><button aria-label="' + desc + '"><img id="' + id + '" src="' + thumb + '" alt="用户上传的媒体 1" width="64" height="64"></button></div>';
      conv.append(step);
      document.getElementById(id).__reactFiber$s = fiber;
    }

    // 1) Sent item after host blob was revoked: thumbHdStore MUST NOT have cached hostBlobForComposer, so it opens disk directly!
    mountSent('sent-host-blob', pngs.thumbA.dataUrl, 'host_blob.png', {
      memoizedProps: {
        mediaItem: { description: 'host_blob.png', mimeType: 'image/png', uri: noCacheDiskUri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
      },
      return: null
    });

    // 2) Live revoked blob memory source + top-level tempmediaStorage diskFallbackPath -> onerror recovers via migrated .user_uploaded HD!
    mountSent('sent-dead-mem-disk', pngs.thumbB.dataUrl, 'dead_mem_disk.png', {
      memoizedProps: { originalUrl: deadBlob1 },
      return: {
        memoizedProps: {
          mediaItem: { description: 'dead_mem_disk.png', mimeType: 'image/png', uri: stagedDiskUri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
        },
        return: null
      }
    });

    // 3) Live revoked blob memory source + missing disk + same-origin /static/artifacts/tempmediaStorage (404 -> migrated 200 OK)!
    mountSent('sent-dead-mem-art', pngs.thumbC.dataUrl, 'dead_mem_art.png', {
      memoizedProps: {
        originalUrl: deadBlob2,
        src: () => '/static/artifacts/tempmediaStorage/media_art_mem.png?csrf=t1'
      },
      return: {
        memoizedProps: {
          mediaItem: { description: 'dead_mem_art.png', mimeType: 'image/png', uri: 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/gone_art_mem.png', payload: { case: 'inlineData', value: new Uint8Array(0) } }
        },
        return: null
      }
    });

    // 4) Dead cached data:image/ entry in thumbHdStore -> first click fails onerror, recovers via disk HD, AND invalidates cache!
    mountSent('sent-dead-cache', pngs.thumbD.dataUrl, 'dead_cache.png', {
      memoizedProps: {
        mediaItem: { description: 'dead_cache.png', mimeType: 'image/png', uri: deadCacheDiskUri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
      },
      return: null
    });
    await new Promise(r => setTimeout(r, 30));
  })()`);

  // 1) Host-owned blob: URL was NOT persisted in thumbHdStore -> reads disk directly (460x260 HD)
  await click('document.getElementById("sent-host-blob")');
  await waitFor('window.__modalMem()?.querySelector("dialog[open] img")?.naturalWidth === 460');
  assert.equal(await evaluate('window.__modalMem().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__memReads.some(p => p.endsWith("host_blob_not_cached.png"))'), true);
  await key('Escape');
  await waitFor('!window.__modalMem()');

  // 2) Dead memory blob triggers onerror -> falls back to diskFallbackPath + deriveMigratedUploadPaths (510x290 HD + reveal uses migrated URI)
  await click('document.getElementById("sent-dead-mem-disk")');
  await waitFor('window.__modalMem()?.querySelector("dialog[open] img")?.naturalWidth === 510');
  assert.equal(await evaluate('window.__modalMem().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.match(await evaluate('window.__modalMem().querySelector(".info").textContent'), /510 × 290/);
  await click('window.__modalMem().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__memReveals.length === 1');
  assert.equal(await evaluate('window.__memReveals[0]'), 'file:///C:/Users/demo/.gemini/antigravity/brain/' + fullCid + '/.user_uploaded/media_mem_err.png');
  await key('Escape');
  await waitFor('!window.__modalMem()');

  // 3) Dead memory blob -> disk ENOENT -> falls back to same-origin artifactFallbackSrc -> migrates to .user_uploaded (475x265 HD)
  await click('document.getElementById("sent-dead-mem-art")');
  await waitFor('window.__modalMem()?.querySelector("dialog[open] img")?.naturalWidth === 475');
  assert.equal(await evaluate('window.__modalMem().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalMem()');

  // 4) Dead cached entry recovers via disk HD AND invalidates thumbHdStore so 2nd open reads disk cleanly without hitting invalid data URL again
  await click('document.getElementById("sent-dead-cache")');
  await waitFor('window.__modalMem()?.querySelector("dialog[open] img")?.naturalWidth === 440');
  assert.equal(await evaluate('window.__modalMem().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalMem()');

  const readsBeforeSecond = await evaluate('window.__memReads.length');
  await click('document.getElementById("sent-dead-cache")');
  await waitFor('window.__modalMem()?.querySelector("dialog[open] img")?.naturalWidth === 440');
  assert.equal(await evaluate('window.__memReads.length > ' + readsBeforeSecond), true, 'after invalidating dead cache entry, next open must go directly to disk readMedia');
  assert.equal(await evaluate('window.__modalMem().querySelector("dialog[open] img").getAttribute("src").startsWith("data:image/png;base64,iVBOR")'), true);
  await key('Escape');
  await waitFor('!window.__modalMem()');
  await evaluate('window.__vMem.dispose()');
});

test('Issue #495 review2 (Chromium): rejects 8-char Antigravity 2.43 URL prefix (/c/0fb35528) & discovers full UUID via React 18 dependencies.firstContext and deep user-input-step walk', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumb: await makePng(28, 18, '#334155'),
      hdCtxCurr: await makePng(495, 275, '#0ea5e9'),
      hdCtxMemo: await makePng(485, 270, '#10b981'),
      hdDeepStep: await makePng(505, 285, '#8b5cf6'),
      hdFullUrl: await makePng(465, 255, '#f59e0b')
    };
  })()`);

  const shortPrefix = '0fb35528';
  const fullUuid = '0fb35528-a659-46ca-ac92-f2fae4c3e81e';
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body></body></html>');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const shortUrl = 'http://127.0.0.1:' + srv.address().port + '/c/' + shortPrefix;
  await page.cdp.send('Page.navigate', { url: shortUrl });
  await waitFor('document.readyState === "complete" && location.pathname === ' + JSON.stringify('/c/' + shortPrefix));
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const pngs = ${JSON.stringify(pngs)};
    const fullUuid = ${JSON.stringify(fullUuid)};
    const base = 'file:///C:/Users/demo/.gemini/antigravity/brain/';
    const stagedShortOnly = base + 'tempmediaStorage/media_short_only.png';
    const stagedCtxCurr = base + 'tempmediaStorage/media_ctx_curr.png';
    const stagedCtxMemo = base + 'tempmediaStorage/media_ctx_memo.png';
    const stagedDeepStep = base + 'tempmediaStorage/media_deep_step.png';
    const stagedFullUrl = base + 'tempmediaStorage/media_full_url.png';

    const readPaths = [];
    document.body.innerHTML = ''
      + '<div data-testid="conversation-view">'
      + '  <div data-testid="user-input-step" id="step-short"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="short_only.png"><img id="img-short-only" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-ctx-curr"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="ctx_curr.png"><img id="img-ctx-curr" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-ctx-memo"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="ctx_memo.png"><img id="img-ctx-memo" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-deep"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="deep_step.png"><img id="img-deep-step" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-full-url"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="full_url.png"><img id="img-full-url" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    // 1) No Fiber/DOM UUID, only URL /c/0fb35528 -> must NOT synthesize brain/0fb35528/.user_uploaded/...
    document.getElementById('img-short-only').__reactFiber$so = {
      memoizedProps: { mediaItem: { description: 'short_only.png', mimeType: 'image/png', uri: stagedShortOnly, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    // 2) Vwd Fiber reads React 18 Context via dependencies.firstContext -> context._currentValue ({ conversationId, location })
    document.getElementById('img-ctx-curr').__reactFiber$cc = {
      memoizedProps: { mediaItem: { description: 'ctx_curr.png', mimeType: 'image/png', uri: stagedCtxCurr, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      dependencies: {
        firstContext: {
          context: { _currentValue: { theme: 'dark' } },
          memoizedValue: { theme: 'dark' },
          next: {
            context: { _currentValue: { conversationId: fullUuid, location: '/c/0fb35528' } },
            next: null
          }
        }
      },
      return: null
    };

    // 3) Vwd Fiber reads React 18 Context via dependencies.firstContext -> memoizedValue
    document.getElementById('img-ctx-memo').__reactFiber$cm = {
      memoizedProps: { mediaItem: { description: 'ctx_memo.png', mimeType: 'image/png', uri: stagedCtxMemo, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      dependencies: {
        firstContext: {
          memoizedValue: { conversationId: fullUuid, location: '/c/0fb35528' },
          next: null
        }
      },
      return: null
    };

    // 4) Deep ancestor (> 8 hops, at depth 20 above user-input-step) holds full UUID in Context Provider
    document.getElementById('img-deep-step').__reactFiber$ds = {
      memoizedProps: { mediaItem: { description: 'deep_step.png', mimeType: 'image/png', uri: stagedDeepStep, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    let stepChain = {
      memoizedProps: { value: { conversationId: fullUuid } },
      return: null
    };
    for (let i = 0; i < 20; i++) {
      stepChain = { memoizedProps: { hop: i }, return: stepChain };
    }
    document.getElementById('step-deep').__reactFiber$step = stepChain;

    // 5) Used after replacing URL pathname to full 36-char UUID /c/<fullUuid>
    document.getElementById('img-full-url').__reactFiber$fu = {
      memoizedProps: { mediaItem: { description: 'full_url.png', mimeType: 'image/png', uri: stagedFullUrl, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      _hdUpgradeDelaysMs: [60000],
      readMedia: async ({ path }) => {
        readPaths.push(path);
        if (path === base + fullUuid + '/.user_uploaded/media_ctx_curr.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdCtxCurr.b64, bytes: pngs.hdCtxCurr.bytes, uri: path };
        if (path === base + fullUuid + '/.user_uploaded/media_ctx_memo.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdCtxMemo.b64, bytes: pngs.hdCtxMemo.bytes, uri: path };
        if (path === base + fullUuid + '/.user_uploaded/media_deep_step.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdDeepStep.b64, bytes: pngs.hdDeepStep.bytes, uri: path };
        if (path === base + fullUuid + '/.user_uploaded/media_full_url.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdFullUrl.b64, bytes: pngs.hdFullUrl.bytes, uri: path };
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__vCid = viewer;
    window.__cidReads = readPaths;
    window.__modalCid = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    viewer.start();
  })()`);

  // 1) Short 8-char URL prefix /c/0fb35528 MUST be rejected (never requests brain/0fb35528/.user_uploaded/...)
  await click('document.getElementById("img-short-only")');
  await waitFor('window.__modalCid()?.querySelector("dialog[open] img")?.naturalWidth === 28');
  assert.equal(await evaluate('window.__cidReads.some(p => p.includes("/0fb35528/"))'), false, 'must never construct bogus brain/0fb35528/.user_uploaded path from 8-char URL prefix');
  await key('Escape');
  await waitFor('!window.__modalCid()');

  // 2) React 18 dependencies.firstContext context._currentValue yields full UUID -> 495x275 HD
  await click('document.getElementById("img-ctx-curr")');
  await waitFor('window.__modalCid()?.querySelector("dialog[open] img")?.naturalWidth === 495');
  assert.equal(await evaluate('window.__modalCid().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalCid()');

  // 3) React 18 dependencies.firstContext memoizedValue yields full UUID -> 485x270 HD
  await click('document.getElementById("img-ctx-memo")');
  await waitFor('window.__modalCid()?.querySelector("dialog[open] img")?.naturalWidth === 485');
  assert.equal(await evaluate('window.__modalCid().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalCid()');

  // 4) Deep ancestor (>8 hops) above user-input-step yields full UUID -> 505x285 HD
  await click('document.getElementById("img-deep-step")');
  await waitFor('window.__modalCid()?.querySelector("dialog[open] img")?.naturalWidth === 505');
  assert.equal(await evaluate('window.__modalCid().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalCid()');

  // 5) Full 36-char UUID in URL pathname IS still accepted -> 465x255 HD
  await evaluate('history.replaceState({}, "", "/c/' + fullUuid + '")');
  await click('document.getElementById("img-full-url")');
  await waitFor('window.__modalCid()?.querySelector("dialog[open] img")?.naturalWidth === 465');
  assert.equal(await evaluate('window.__modalCid().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  assert.equal(await evaluate('window.__cidReads.some(p => p.includes("/0fb35528/"))'), false);
  await key('Escape');
  await waitFor('!window.__modalCid()');
  await evaluate('window.__vCid.dispose()');
});

test('Issue #495 review2 (Chromium): open lightbox auto-upgrades thumbnail -> HD once .user_uploaded becomes ready (with React 18 alternate re-probe, document.hidden pause/resume, bounded cap, and Escape/dispose timer cancellation)', { timeout: 45000 }, async t => {
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }

    const thumb = await makePng(32, 20, '#334155');
    const hdLate = await makePng(540, 300, '#16a34a');
    const hdVis = await makePng(480, 260, '#2563eb');
    const cid = 'aabbccdd-1122-4333-8444-556677889900';
    const stagedLateUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_late.png';
    const liveLateUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/media_late.png';
    const stagedCancelUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_cancel.png';
    const stagedBoundUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_bound.png';
    const stagedVisUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/tempmediaStorage/media_vis.png';
    const liveVisUri = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/media_vis.png';

    document.body.innerHTML = ''
      + '<div data-testid="conversation-view">'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="late_migration.png"><img id="img-late" src="' + thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="cancel_test.png"><img id="img-cancel" src="' + thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="bound_test.png"><img id="img-bound" src="' + thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="vis_test.png"><img id="img-vis" src="' + thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    // React 18 double-buffered Fiber tree for img-late: starts on Render 1 (stagedLateUri, no cid), later commits Render 2 (liveLateUri + cid)
    const fiberRoot = { current: null };
    const rootA = { tag: 3, stateNode: fiberRoot, return: null, child: null, sibling: null, alternate: null };
    const rootB = { tag: 3, stateNode: fiberRoot, return: null, child: null, sibling: null, alternate: rootA };
    rootA.alternate = rootB;
    const vwdA = {
      tag: 0, return: rootA, child: null, sibling: null, alternate: null,
      memoizedProps: { mediaItem: { description: 'late_migration.png', mimeType: 'image/png', uri: stagedLateUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } }
    };
    const vwdB = {
      tag: 0, return: rootB, child: null, sibling: null, alternate: vwdA,
      memoizedProps: { mediaItem: { description: 'late_migration.png', mimeType: 'image/png', uri: liveLateUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      dependencies: { firstContext: { memoizedValue: { conversationId: cid }, next: null } }
    };
    vwdA.alternate = vwdB;
    const imgA = { tag: 5, return: vwdA, child: null, sibling: null, alternate: null, memoizedProps: { src: thumb.dataUrl } };
    const imgB = { tag: 5, return: vwdB, child: null, sibling: null, alternate: imgA, memoizedProps: { src: thumb.dataUrl } };
    imgA.alternate = imgB;
    vwdA.child = imgA;
    vwdB.child = imgB;
    rootA.child = vwdA;
    rootB.child = vwdB;
    fiberRoot.current = rootA; // Render 1 active initially
    document.getElementById('img-late').__reactFiber$late = imgA;

    document.getElementById('img-cancel').__reactFiber$c = {
      memoizedProps: { mediaItem: { description: 'cancel_test.png', mimeType: 'image/png', uri: stagedCancelUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('img-bound').__reactFiber$b = {
      memoizedProps: { mediaItem: { description: 'bound_test.png', mimeType: 'image/png', uri: stagedBoundUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('img-vis').__reactFiber$v = {
      memoizedProps: { mediaItem: { description: 'vis_test.png', mimeType: 'image/png', uri: stagedVisUri, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      dependencies: { firstContext: { context: { _currentValue: { conversationId: cid } }, next: null } },
      return: null
    };

    window.__lateReady = false;
    window.__visReady = false;
    window.__commitLateRender2 = () => {
      window.__lateReady = true;
      fiberRoot.current = rootB;
    };
    const readLog = [];
    const reveals = [];
    window.__upgReads = readLog;
    window.__upgReveals = reveals;
    window.__modalUpg = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;

    // 1) Default backoff viewer (real 1200ms first retry) to prove real production default delay works seamlessly
    const defaultViewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      readMedia: async ({ path }) => {
        readLog.push(path);
        if (window.__lateReady && path === liveLateUri) {
          return { ok: true, kind: 'image', mime: 'image/png', base64: hdLate.b64, bytes: hdLate.bytes, uri: liveLateUri };
        }
        return { ok: false, reason: 'file_not_found' };
      },
      revealFile: async p => { reveals.push(p); return { ok: true }; }
    });
    window.__vUpgDefault = defaultViewer;
    window.__makeFastViewer = () => {
      defaultViewer.dispose();
      const fastViewer = AGMediaLightbox.createMediaLightbox({
        t: k => k,
        lightboxEnabled: true,
        _hdUpgradeDelaysMs: [70, 90, 110],
        readMedia: async ({ path }) => {
          readLog.push(path);
          if (window.__visReady && path === liveVisUri) {
            return { ok: true, kind: 'image', mime: 'image/png', base64: hdVis.b64, bytes: hdVis.bytes, uri: liveVisUri };
          }
          return { ok: false, reason: 'file_not_found' };
        }
      });
      window.__vUpgFast = fastViewer;
      fastViewer.start();
    };
    defaultViewer.start();
  })()`);

  // 1) Open while migration is still in flight -> starts as 32x20 thumbnail with "thumb" badge
  await click('document.getElementById("img-late")');
  await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 32');
  assert.equal(await evaluate('window.__modalUpg().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');

  // Keep lightbox open: after 200ms backend completes migration & commits React 18 Render-2 alternate Fiber
  await evaluate('setTimeout(() => window.__commitLateRender2(), 200)');

  // Lightbox seamlessly auto-upgrades in-place on the real default 1.2s retry without reopening!
  await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 540', 5000);
  const upgraded = await evaluate(`(() => {
    const sr = window.__modalUpg();
    return {
      badge: sr.querySelector('[data-hd-badge]').dataset.hdBadge,
      info: sr.querySelector('.info').textContent,
      readsNow: window.__upgReads.length
    };
  })()`);
  assert.equal(upgraded.badge, 'hd', 'upgraded badge must switch to hd (Original)');
  assert.match(upgraded.info, /540 × 300/, 'header dimensions must update to HD size');
  assert.match(upgraded.info, /(?:KiB|B)/, 'header must display HD byte size after upgrade');
  await click('window.__modalUpg().querySelector("[data-action=\'reveal\']")');
  await waitFor('window.__upgReveals.length === 1');
  assert.equal(await evaluate('window.__upgReveals[0]'), 'file:///C:/Users/demo/.gemini/antigravity/brain/aabbccdd-1122-4333-8444-556677889900/.user_uploaded/media_late.png');
  await key('Escape');
  await waitFor('!window.__modalUpg()');

  // Switch to fast-backoff viewer for deterministic cancellation, bounded-cap, and document.hidden pause/resume checks
  await evaluate('window.__makeFastViewer()');

  // 2) Escape cancellation: close lightbox before first retry fires -> ZERO ghost readMedia calls afterwards
  await click('document.getElementById("img-cancel")');
  await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 32');
  await key('Escape');
  await waitFor('!window.__modalUpg()');
  const readsAfterEsc = await evaluate('window.__upgReads.length');
  await evaluate('new Promise(r => setTimeout(r, 450))');
  assert.equal(await evaluate('window.__upgReads.length'), readsAfterEsc, 'Escape/dispose must cancel all pending upgrade timers with zero ghost readMedia calls');

  // 3) Bounded cap: with 3 configured retries ([70, 90, 110]), permanently missing file stops after exact 3 retries
  const readsBeforeBound = await evaluate('window.__upgReads.length');
  await click('document.getElementById("img-bound")');
  await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 32');
  await evaluate('new Promise(r => setTimeout(r, 550))');
  const boundDelta = await evaluate('window.__upgReads.length - ' + readsBeforeBound);
  // 1 initial loadSelection read + 3 bounded upgrade retries = 4 total reads (never unbounded)
  assert.equal(boundDelta, 4, 'bounded auto-upgrade must stop strictly after max attempts (1 initial + 3 retries = 4)');
  await key('Escape');
  await waitFor('!window.__modalUpg()');

  // 4) document.hidden pauses upgrade retries, then resumes and upgrades to 480x260 HD when visible again
  const origHiddenPatched = await evaluate(`(() => {
    window.__origHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') || Object.getOwnPropertyDescriptor(document, 'hidden');
    window.__fakeHidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__fakeHidden });
    return document.hidden === true;
  })()`);
  assert.equal(origHiddenPatched, true);
  try {
    const readsBeforeHidden = await evaluate('window.__upgReads.length');
    await click('document.getElementById("img-vis")');
    await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 32');
    const readsAfterInitialOpen = await evaluate('window.__upgReads.length');
    assert.ok(readsAfterInitialOpen > readsBeforeHidden);
    // Wait longer than all 3 backoff delays while hidden -> must perform ZERO retry reads
    await evaluate('new Promise(r => setTimeout(r, 350))');
    assert.equal(await evaluate('window.__upgReads.length'), readsAfterInitialOpen, 'upgrade retries must pause completely while document.hidden is true');

    // Now mark disk ready and restore visibility -> resumes and upgrades seamlessly to 480x260 HD!
    await evaluate(`(() => {
      window.__visReady = true;
      window.__fakeHidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    })()`);
    await waitFor('window.__modalUpg()?.querySelector("dialog[open] img")?.naturalWidth === 480', 3000);
    assert.equal(await evaluate('window.__modalUpg().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
    await key('Escape');
    await waitFor('!window.__modalUpg()');
  } finally {
    await evaluate(`(() => {
      try {
        if (window.__origHiddenDesc) Object.defineProperty(document, 'hidden', window.__origHiddenDesc);
        else delete document.hidden;
      } catch {}
      window.__vUpgFast?.dispose();
    })()`);
  }
});

test('Issue #495 review3 (Chromium): transient disk errors (media_changed/unavailable), standalone artifact auto-upgrade, detached sourceNode recovery, and permanent rejection cap', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumbA: await makePng(30, 18, '#334155'),
      thumbB: await makePng(30, 18, '#475569'),
      thumbC: await makePng(30, 18, '#1e293b'),
      thumbD: await makePng(30, 18, '#0f172a'),
      thumbE: await makePng(30, 18, '#1f2937'),
      hdMediaChanged: await makePng(515, 285, '#0ea5e9'),
      hdUnavailableMig: await makePng(495, 275, '#10b981'),
      hdArtLate: await makePng(470, 260, '#f59e0b'),
      hdRebound: await makePng(530, 295, '#8b5cf6')
    };
  })()`);

  const cid = '22334455-6677-4888-9999-aabbccddeeff';
  let artLateReady = false;
  const hdArtBuf = Buffer.from(pngs.hdArtLate.b64, 'base64');
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body></body></html>');
      return;
    }
    if (req.url === '/static/artifacts/' + cid + '/.user_uploaded/art_late.png?csrf=t2' && artLateReady) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(hdArtBuf);
      return;
    }
    if (req.url === '/__toggle-art-ready') {
      artLateReady = true;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/';
  await page.cdp.send('Page.navigate', { url: baseUrl });
  await waitFor('document.readyState === "complete" && location.href.startsWith(' + JSON.stringify(baseUrl) + ')');
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const pngs = ${JSON.stringify(pngs)};
    const cid = ${JSON.stringify(cid)};
    const base = 'file:///C:/Users/demo/.gemini/antigravity/brain/';
    const stagedMc = base + 'tempmediaStorage/media_mc.png';
    const liveMc = base + cid + '/.user_uploaded/media_mc.png';
    const stagedUnavail = base + 'tempmediaStorage/media_unavail.png';
    const liveUnavail = base + cid + '/.user_uploaded/media_unavail.png';
    const liveRebound = base + cid + '/.user_uploaded/media_rebound.png';
    const deniedPath = base + cid + '/.user_uploaded/media_denied.png';

    document.body.innerHTML = ''
      + '<div data-testid="conversation-view" data-cascade-id="' + cid + '" id="conv">'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="mc.png"><img id="img-mc" src="' + pngs.thumbA.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="unavail.png"><img id="img-unavail" src="' + pngs.thumbB.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step" id="step-art"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="art_late.png"><img id="img-art-late" src="' + pngs.thumbC.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-queued-msg-id="q-rebound" id="queued-rebound">'
      + '    <button aria-label="Open rebound.png"><img id="img-rebound-old" src="' + pngs.thumbD.dataUrl + '" alt="图片附件" width="64" height="64"></button>'
      + '  </div>'
      + '  <div data-testid="user-input-step" id="step-denied"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="denied.png"><img id="img-denied" src="' + pngs.thumbE.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    document.getElementById('img-mc').__reactFiber$mc = {
      memoizedProps: { mediaItem: { description: 'mc.png', mimeType: 'image/png', uri: stagedMc, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('img-unavail').__reactFiber$u = {
      memoizedProps: { mediaItem: { description: 'unavail.png', mimeType: 'image/png', uri: stagedUnavail, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };
    document.getElementById('img-art-late').__reactFiber$al = {
      memoizedProps: { src: () => '/static/artifacts/tempmediaStorage/art_late.png?csrf=t2' },
      return: null
    };
    document.getElementById('img-rebound-old').__reactFiber$ro = { memoizedProps: {}, return: null };
    document.getElementById('img-denied').__reactFiber$dn = {
      memoizedProps: { mediaItem: { description: 'denied.png', mimeType: 'image/png', uri: deniedPath, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    window.__mcReady = false;
    window.__canRead = true;
    const reads = [];
    window.__rev3Reads = reads;
    window.__modalRev3 = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;

    window.__remountRebound = () => {
      document.getElementById('queued-rebound')?.remove();
      const step = document.createElement('div');
      step.dataset.testid = 'user-input-step';
      step.innerHTML = '<div data-testid="user-message-media-scroll"><button aria-label="rebound.png"><img id="img-rebound-new" src="' + pngs.thumbD.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button></div>';
      document.getElementById('conv').append(step);
      document.getElementById('img-rebound-new').__reactFiber$rn = {
        memoizedProps: { mediaItem: { description: 'rebound.png', mimeType: 'image/png', uri: liveRebound, payload: { case: 'inlineData', value: new Uint8Array(0) } } },
        return: null
      };
    };

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      canReadFiles: () => window.__canRead,
      _hdUpgradeDelaysMs: [70, 90, 120],
      readMedia: async ({ path }) => {
        reads.push(path);
        if (path === stagedMc) return { ok: false, reason: 'media_changed' };
        if (path === liveMc) {
          return window.__mcReady
            ? { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdMediaChanged.b64, bytes: pngs.hdMediaChanged.bytes, uri: liveMc }
            : { ok: false, reason: 'media_changed' };
        }
        if (path === stagedUnavail) return { ok: false, reason: 'unavailable' };
        if (path === liveUnavail) return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdUnavailableMig.b64, bytes: pngs.hdUnavailableMig.bytes, uri: liveUnavail };
        if (path === liveRebound) return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdRebound.b64, bytes: pngs.hdRebound.bytes, uri: liveRebound };
        if (path === deniedPath) return { ok: false, reason: 'permission_denied' };
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__vRev3 = viewer;
    viewer.start();
  })()`);

  // A) media_changed (transient mid-write) degrades to thumb, then auto-upgrades once write settles!
  await click('document.getElementById("img-mc")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await evaluate('window.__mcReady = true');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 515', 3000);
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev3()');

  // B) unavailable (EBUSY lock on staged tempmediaStorage) immediately tries migrated .user_uploaded path on first open!
  await click('document.getElementById("img-unavail")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 495', 3000);
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev3()');

  // C) Standalone artifactUrl (404 initially + sourceNode detached) STILL auto-upgrades via item.artifactFallbackSrc + migration!
  await evaluate('window.__canRead = false');
  await click('document.getElementById("img-art-late")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await evaluate('document.getElementById("step-art").remove(); fetch("/__toggle-art-ready");');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 470', 3000);
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev3()');
  await evaluate('window.__canRead = true');

  // D) Detached sourceNode recovery: queued <img> unmounts and new sent <img> mounts with same deterministic thumb src -> upgrades to 530x295 HD!
  await click('document.getElementById("img-rebound-old")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await evaluate('window.__remountRebound()');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 530', 3000);
  assert.equal(await evaluate('window.__modalRev3().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalRev3()');

  // E) Permanent disk rejection (permission_denied) with no alternative artifact performs strictly 1 initial read and ZERO upgrade retries (even while sourceNode stays connected)!
  const readsBeforeDenied = await evaluate('window.__rev3Reads.length');
  await click('document.getElementById("img-denied")');
  await waitFor('window.__modalRev3()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  await evaluate('new Promise(r => setTimeout(r, 350))');
  assert.equal(await evaluate('window.__rev3Reads.length - ' + readsBeforeDenied), 1, 'permanent permission_denied with no alternative artifact must perform strictly 1 initial read and zero upgrade retries');
  await key('Escape');
  await waitFor('!window.__modalRev3()');
  await evaluate('window.__vRev3.dispose()');
});

test('Issue #495 review3 (Chromium): dead raw inlineData/File blacklist across reopens, multi-slide switch state & cancellation integrity, and data:image/ ranking above host blob:', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumb0: await makePng(30, 18, '#334155'),
      thumb1: await makePng(30, 18, '#475569'),
      thumb2: await makePng(30, 18, '#1e293b'),
      thumb3: await makePng(30, 18, '#0f172a'),
      hdSlide0: await makePng(520, 280, '#2563eb'),
      hdSlide1Art: await makePng(465, 260, '#059669'),
      hdCorruptFallback: await makePng(485, 270, '#7c3aed'),
      hdDataWins: await makePng(450, 250, '#d97706')
    };
  })()`);

  const cid = '33445566-7788-4999-aaaa-bbccddeeff00';
  let slide1ArtReady = false;
  const slide1ArtBuf = Buffer.from(pngs.hdSlide1Art.b64, 'base64');
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body></body></html>');
      return;
    }
    if (req.url === '/static/artifacts/' + cid + '/.user_uploaded/slide1_art.png?csrf=s1' && slide1ArtReady) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(slide1ArtBuf);
      return;
    }
    if (req.url === '/__slide1-art-ready') {
      slide1ArtReady = true;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/';
  await page.cdp.send('Page.navigate', { url: baseUrl });
  await waitFor('document.readyState === "complete" && location.href.startsWith(' + JSON.stringify(baseUrl) + ')');
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const pngs = ${JSON.stringify(pngs)};
    const cid = ${JSON.stringify(cid)};
    const base = 'file:///C:/Users/demo/.gemini/antigravity/brain/' + cid + '/.user_uploaded/';
    const slide0Uri = base + 'slide0.png';
    const corruptDiskUri = base + 'corrupt_fallback.png';

    // Track URL.createObjectURL calls to prove blacklisted dead raw inlineData is NOT re-minted on reopen
    window.__createObjUrlCount = 0;
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    const deadBlobSlide1 = origCreateObjectURL(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
    const deadHostBlobRank = origCreateObjectURL(new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' }));
    URL.revokeObjectURL(deadBlobSlide1);
    URL.revokeObjectURL(deadHostBlobRank);
    URL.createObjectURL = function (...args) {
      window.__createObjUrlCount++;
      return origCreateObjectURL(...args);
    };

    // Valid PNG magic header followed by invalid bytes -> passes detectInlineImageMime, fails Chromium decode
    const corruptInlineBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]);

    document.body.innerHTML = ''
      + '<div class="surface-composer" id="comp-r3"></div>'
      + '<div data-testid="conversation-view" data-cascade-id="' + cid + '">'
      + '  <div data-testid="user-input-step" id="step-multi"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="slide0.png"><img id="img-s0" src="' + pngs.thumb0.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '    <button aria-label="slide1.png"><img id="img-s1" src="' + pngs.thumb1.dataUrl + '" alt="用户上传的媒体 2" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="corrupt.png"><img id="img-corrupt" src="' + pngs.thumb2.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="data_wins.png"><img id="img-data-wins" src="' + pngs.thumb3.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    window.__s0DiskAvailable = false;
    window.__s0Fiber = { memoizedProps: {}, return: null };
    document.getElementById('img-s0').__reactFiber$s0 = window.__s0Fiber;

    // Slide 1: dead memory blob (with stale bytes=99999) + artifactFallbackSrc that starts 404
    document.getElementById('img-s1').__reactFiber$s1 = {
      memoizedProps: {
        originalUrl: deadBlobSlide1,
        src: () => '/static/artifacts/tempmediaStorage/slide1_art.png?csrf=s1'
      },
      return: null
    };

    // Corrupt raw Uint8Array STILL on Fiber + valid diskFallbackPath
    document.getElementById('img-corrupt').__reactFiber$cr = {
      memoizedProps: {
        mediaItem: {
          description: 'corrupt.png',
          mimeType: 'image/png',
          uri: corruptDiskUri,
          payload: { case: 'inlineData', value: corruptInlineBytes }
        }
      },
      return: null
    };

    const reads = [];
    window.__r3bReads = reads;
    window.__modalR3b = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;
    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      _hdUpgradeDelaysMs: [70, 90, 120],
      readMedia: async ({ path }) => {
        reads.push(path);
        if (path === slide0Uri && window.__s0DiskAvailable) {
          return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdSlide0.b64, bytes: pngs.hdSlide0.bytes, uri: slide0Uri };
        }
        if (path === corruptDiskUri) {
          return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdCorruptFallback.b64, bytes: pngs.hdCorruptFallback.bytes, uri: corruptDiskUri };
        }
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__vR3b = viewer;
    viewer.start();

    // Pre-index a non-revokable data:image/ HD URL in composer for thumb3
    const compCard = document.createElement('div');
    compCard.dataset.testid = 'input-attachment';
    compCard.innerHTML = '<button data-testid="input-attachment-open" aria-label="Open data_wins.png"><img id="comp-dw" src="' + pngs.thumb3.dataUrl + '" alt="图片附件"></button>';
    document.getElementById('comp-r3').append(compCard);
    document.getElementById('comp-dw').__reactFiber$dw = {
      memoizedProps: { name: 'data_wins.png', src: () => pngs.hdDataWins.dataUrl },
      return: null
    };
    await new Promise(r => setTimeout(r, 35));
    compCard.remove();

    // Sent message Fiber has a REVOKED host blob: URL -> cached non-revokable data:image/ must beat it!
    document.getElementById('img-data-wins').__reactFiber$sdw = {
      memoizedProps: { originalUrl: deadHostBlobRank },
      return: null
    };
    window.__attachS0Disk = () => {
      window.__s0DiskAvailable = true;
      window.__s0Fiber.memoizedProps = {
        mediaItem: { description: 'slide0.png', mimeType: 'image/png', uri: slide0Uri, payload: { case: 'inlineData', value: new Uint8Array(0) } }
      };
    };
  })()`);

  // 1) Corrupt Uint8Array still on Fiber: 1st open recovers via disk HD AND blacklists the raw Uint8Array so 2nd open mints ZERO new blob URLs!
  await click('document.getElementById("img-corrupt")');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 485');
  assert.equal(await evaluate('window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalR3b()');
  const blobCountAfterFirst = await evaluate('window.__createObjUrlCount');
  assert.equal(blobCountAfterFirst, 1, 'first open creates 1 blob URL for corrupt inlineData before blacklisting');
  await click('document.getElementById("img-corrupt")');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 485');
  assert.equal(await evaluate('window.__createObjUrlCount'), blobCountAfterFirst, '2nd open must NOT re-mint a blob URL for blacklisted dead inlineData');
  await key('Escape');
  await waitFor('!window.__modalR3b()');

  // 2) Multi-slide: Slide 0 opens thumbnail-only -> upgrades to disk HD -> disk becomes missing -> ArrowRight -> ArrowLeft MUST show thumb badge (never falsely hd!)
  await click('document.getElementById("img-s0")');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  assert.equal(await evaluate('window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb');
  await evaluate('window.__attachS0Disk()');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 520', 3000);
  assert.equal(await evaluate('window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');

  // Switch to Slide 1 (dead memory blob -> degrades to thumb with pending upgrade), then make Slide 0 disk unavailable and switch back to Slide 0!
  await key('ArrowRight');
  await waitFor('window.__modalR3b()?.querySelector("[data-progress]")?.textContent === "2 / 2" && window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  await evaluate('window.__s0DiskAvailable = false');
  await key('ArrowLeft');
  await waitFor('window.__modalR3b()?.querySelector("[data-progress]")?.textContent === "1 / 2" && window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  assert.equal(await evaluate('window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge'), 'thumb', 'revisiting slide 0 after disk becomes unavailable must display thumb badge, never stale hd badge');

  // Switch back to Slide 1 and let artifact become ready -> upgrades to 465x260 WITHOUT stale dead-memory byte count!
  await key('ArrowRight');
  await waitFor('window.__modalR3b()?.querySelector("[data-progress]")?.textContent === "2 / 2" && window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 30');
  await evaluate('fetch("/__slide1-art-ready")');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 465', 3000);
  const s1Info = await evaluate('({ badge: window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge, info: window.__modalR3b().querySelector(".info").textContent })');
  assert.equal(s1Info.badge, 'hd');
  assert.equal(s1Info.info, '465 × 260', 'artifact upgrade after dead memory source must not leak stale memory byte counts');
  await key('Escape');
  await waitFor('!window.__modalR3b()');

  // 3) Cached non-revokable data:image/ URL in thumbHdStore ranks above revokable host blob: URL on Fiber (loads 450x250 directly)
  await click('document.getElementById("img-data-wins")');
  await waitFor('window.__modalR3b()?.querySelector("dialog[open] img")?.naturalWidth === 450');
  assert.equal(await evaluate('window.__modalR3b().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalR3b()');
  await evaluate('window.__vR3b.dispose()');
});

test('Issue #495 review3 (Chromium): React Context UUID ignores unrelated bare UUID shadowing, reads direct Provider string value, isolates split-pane views, and verifies getConversationId prefix', { timeout: 45000 }, async t => {
  const http = require('node:http');
  const { openTestBrowser } = require('./isolated-browser');
  const page = await openTestBrowser(t, profile.homeDir);
  if (!page) return;
  const { evaluate, waitFor, click, key } = page;

  const pngs = await evaluate(`(async () => {
    async function makePng(w, h, color) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return { b64: btoa(bin), bytes: u8.byteLength, dataUrl: 'data:image/png;base64,' + btoa(bin) };
    }
    return {
      thumb: await makePng(28, 18, '#334155'),
      hdNamed: await makePng(500, 280, '#0ea5e9'),
      hdProviderStr: await makePng(490, 275, '#10b981'),
      hdPane2: await makePng(480, 270, '#8b5cf6'),
      hdExternal: await makePng(470, 265, '#f59e0b')
    };
  })()`);

  const shortPrefix = '0fb35528';
  const realUuid = '0fb35528-a659-46ca-ac92-f2fae4c3e81e';
  const accountUuid = '99999999-1111-4222-8333-444444444444';
  const pane1Uuid = 'aaaaaaaa-1111-4222-8333-111111111111';
  const pane2Uuid = 'bbbbbbbb-1111-4222-8333-222222222222';
  const staleUuid = 'dddddddd-1111-4222-8333-444444444444';

  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body></body></html>');
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  t.after(() => srv.close());
  const shortUrl = 'http://127.0.0.1:' + srv.address().port + '/c/' + shortPrefix;
  await page.cdp.send('Page.navigate', { url: shortUrl });
  await waitFor('document.readyState === "complete" && location.pathname === ' + JSON.stringify('/c/' + shortPrefix));
  await evaluate(LIGHTBOX_SRC);

  await evaluate(`(async () => {
    const pngs = ${JSON.stringify(pngs)};
    const realUuid = ${JSON.stringify(realUuid)};
    const accountUuid = ${JSON.stringify(accountUuid)};
    const pane1Uuid = ${JSON.stringify(pane1Uuid)};
    const pane2Uuid = ${JSON.stringify(pane2Uuid)};
    const staleUuid = ${JSON.stringify(staleUuid)};
    const base = 'file:///C:/Users/demo/.gemini/antigravity/brain/';

    document.body.innerHTML = ''
      + '<div data-testid="conversation-view" data-cascade-id="' + pane1Uuid + '" id="pane-1">'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="ctx_shadow.png"><img id="img-shadow" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="provider_str.png"><img id="img-provider" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>'
      + '<div data-testid="conversation-view" data-session-id="' + pane2Uuid + '" id="pane-2">'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="pane2_sid.png"><img id="img-pane2" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>'
      + '<div data-testid="conversation-view" id="pane-3-unlabeled">'
      + '  <div data-testid="user-input-step"><div data-testid="user-message-media-scroll">'
      + '    <button aria-label="pane3_iso.png"><img id="img-pane3" src="' + pngs.thumb.dataUrl + '" alt="用户上传的媒体 1" width="64" height="64"></button>'
      + '  </div></div>'
      + '</div>';

    // 1) Bare AccountIdContext UUID sits BEFORE ConversationContext { conversationId: realUuid } -> named conversationId MUST win!
    document.getElementById('img-shadow').__reactFiber$sh = {
      memoizedProps: { mediaItem: { description: 'ctx_shadow.png', mimeType: 'image/png', uri: base + 'tempmediaStorage/media_shadow.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      dependencies: {
        firstContext: {
          memoizedValue: accountUuid,
          context: { _currentValue: accountUuid },
          next: {
            memoizedValue: { conversationId: realUuid, location: '/c/0fb35528' },
            next: null
          }
        }
      },
      return: null
    };

    // 2) Ancestor React Context Provider has direct string value="<realUuid>" (no { conversationId } wrapper)
    document.getElementById('img-provider').__reactFiber$pr = {
      memoizedProps: { mediaItem: { description: 'provider_str.png', mimeType: 'image/png', uri: base + 'tempmediaStorage/media_provider.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: {
        tag: 10,
        memoizedProps: { value: realUuid },
        return: null
      }
    };

    // 3) Split-pane Pane 2 uses data-session-id (no data-cascade-id) -> must resolve Pane 2's UUID, not Pane 1!
    document.getElementById('img-pane2').__reactFiber$p2 = {
      memoizedProps: { mediaItem: { description: 'pane2_sid.png', mimeType: 'image/png', uri: base + 'tempmediaStorage/media_pane2.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    // 4) Unlabeled Pane 3 in split-pane mode -> must NEVER steal Pane 1's data-cascade-id!
    document.getElementById('img-pane3').__reactFiber$p3 = {
      memoizedProps: { mediaItem: { description: 'pane3_iso.png', mimeType: 'image/png', uri: base + 'tempmediaStorage/media_pane3.png', payload: { case: 'inlineData', value: new Uint8Array(0) } } },
      return: null
    };

    const reads = [];
    window.__r3cReads = reads;
    window.__extCidVal = staleUuid;
    window.__modalR3c = () => document.querySelector('[data-ag-media-lightbox]')?.shadowRoot;

    const viewer = AGMediaLightbox.createMediaLightbox({
      t: k => k,
      lightboxEnabled: true,
      _hdUpgradeDelaysMs: [60000],
      getConversationId: () => window.__extCidVal,
      readMedia: async ({ path }) => {
        reads.push(path);
        if (path === base + realUuid + '/.user_uploaded/media_shadow.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdNamed.b64, bytes: pngs.hdNamed.bytes, uri: path };
        if (path === base + realUuid + '/.user_uploaded/media_provider.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdProviderStr.b64, bytes: pngs.hdProviderStr.bytes, uri: path };
        if (path === base + pane2Uuid + '/.user_uploaded/media_pane2.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdPane2.b64, bytes: pngs.hdPane2.bytes, uri: path };
        if (path === base + realUuid + '/.user_uploaded/media_pane3.png') return { ok: true, kind: 'image', mime: 'image/png', base64: pngs.hdExternal.b64, bytes: pngs.hdExternal.bytes, uri: path };
        return { ok: false, reason: 'file_not_found' };
      }
    });
    window.__vR3c = viewer;
    viewer.start();
  })()`);

  // 1) Named conversationId beats earlier bare AccountIdContext UUID!
  await click('document.getElementById("img-shadow")');
  await waitFor('window.__modalR3c()?.querySelector("dialog[open] img")?.naturalWidth === 500');
  assert.equal(await evaluate('window.__r3cReads.some(p => p.includes("99999999"))'), false, 'unrelated bare UUID context must not shadow named conversationId');
  await key('Escape');
  await waitFor('!window.__modalR3c()');

  // 2) Direct string Context Provider value="<realUuid>" is discovered!
  await click('document.getElementById("img-provider")');
  await waitFor('window.__modalR3c()?.querySelector("dialog[open] img")?.naturalWidth === 490');
  assert.equal(await evaluate('window.__modalR3c().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalR3c()');

  // 3) Split-pane Pane 2 reads its own data-session-id instead of Pane 1!
  await click('document.getElementById("img-pane2")');
  await waitFor('window.__modalR3c()?.querySelector("dialog[open] img")?.naturalWidth === 480');
  assert.equal(await evaluate('window.__modalR3c().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalR3c()');

  // 4) Unlabeled Pane 3 must NEVER steal Pane 1's UUID AND must reject stale/mismatched getConversationId()!
  await click('document.getElementById("img-pane3")');
  await waitFor('window.__modalR3c()?.querySelector("dialog[open] img")?.naturalWidth === 28');
  assert.equal(await evaluate('window.__r3cReads.some(p => p.includes("aaaaaaaa") || p.includes("dddddddd"))'), false, 'must neither steal Pane 1 UUID nor accept prefix-mismatched stale getConversationId');
  await key('Escape');
  await waitFor('!window.__modalR3c()');

  // 5) When Pane 3 is focused and getConversationId() returns prefix-matching full UUID -> accepted and loads 470x265 HD!
  await evaluate(`(() => {
    document.getElementById('pane-3-unlabeled').setAttribute('data-focused', 'true');
    window.__extCidVal = ${JSON.stringify(realUuid)};
  })()`);
  await click('document.getElementById("img-pane3")');
  await waitFor('window.__modalR3c()?.querySelector("dialog[open] img")?.naturalWidth === 470');
  assert.equal(await evaluate('window.__modalR3c().querySelector("[data-hd-badge]").dataset.hdBadge'), 'hd');
  await key('Escape');
  await waitFor('!window.__modalR3c()');
  await evaluate('window.__vR3c.dispose()');
});
