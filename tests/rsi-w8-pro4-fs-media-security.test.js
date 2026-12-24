'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isolateTestProfile } = require('./isolated-profile');

const profile = isolateTestProfile();
const mediaPreview = require('../lib/meter-media-preview');
const wsFs = require('../lib/meter-workspace-fs');

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const VALID_MP4 = Buffer.concat([
  Buffer.from('000000206674797069736f6d00000000', 'hex'),
  Buffer.alloc(4096, 0x41)
]);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(profile.homeDir, prefix));
}

function linkDir(target, linkPath) {
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

test('R8-08: untrusted ancestor junction/symlink with nested subdirectory is blocked with symlink_unsafe while trusted state root junction succeeds', async (t) => {
  const base = makeTempDir('r808-junc-');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const externalTarget = path.join(base, 'external-real');
  const externalSub = path.join(externalTarget, 'sub', 'deep');
  fs.mkdirSync(externalSub, { recursive: true });
  fs.writeFileSync(path.join(externalTarget, 'root.png'), VALID_PNG);
  fs.writeFileSync(path.join(externalSub, 'a.png'), VALID_PNG);

  const untrustedLink = path.join(base, 'untrusted_link');
  linkDir(externalTarget, untrustedLink);

  const nestedViaUntrusted = path.join(untrustedLink, 'sub', 'deep', 'a.png');
  const readBlocked = await mediaPreview.readLocalMediaSlice(nestedViaUntrusted);
  assert.equal(readBlocked.ok, false);
  assert.equal(readBlocked.reason, 'symlink_unsafe');

  const siblingBlocked = await mediaPreview.listSiblingMedia(nestedViaUntrusted);
  assert.equal(siblingBlocked.ok, false);
  assert.equal(siblingBlocked.reason, 'symlink_unsafe');

  const directViaUntrusted = path.join(untrustedLink, 'root.png');
  const directBlocked = await mediaPreview.readLocalMediaSlice(directViaUntrusted);
  assert.equal(directBlocked.ok, false);
  assert.equal(directBlocked.reason, 'symlink_unsafe');

  const outsideTmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'r808-ext-'));
  t.after(() => fs.rmSync(outsideTmpBase, { recursive: true, force: true }));
  const outsideFakeBrain = path.join(outsideTmpBase, 'real-ext', 'brain', 'sess-x', '.user_uploaded');
  fs.mkdirSync(outsideFakeBrain, { recursive: true });
  fs.writeFileSync(path.join(outsideFakeBrain, 'spoof.png'), VALID_PNG);
  const outsideLink = path.join(outsideTmpBase, 'ext_link');
  linkDir(path.join(outsideTmpBase, 'real-ext'), outsideLink);
  const outsideSpoofBlocked = await mediaPreview.readLocalMediaSlice(
    path.join(outsideLink, 'brain', 'sess-x', '.user_uploaded', 'spoof.png')
  );
  assert.equal(outsideSpoofBlocked.ok, false);
  assert.equal(outsideSpoofBlocked.reason, 'symlink_unsafe');

  const escapeFromHomeLink = path.join(base, 'escape-to-outside');
  linkDir(path.join(outsideTmpBase, 'real-ext'), escapeFromHomeLink);
  const escapeBlocked = await mediaPreview.readLocalMediaSlice(
    path.join(escapeFromHomeLink, 'brain', 'sess-x', '.user_uploaded', 'spoof.png')
  );
  assert.equal(escapeBlocked.ok, false);
  assert.equal(escapeBlocked.reason, 'symlink_unsafe');

  const trustedRealState = path.join(base, 'real-state-dir');
  const trustedSub = path.join(trustedRealState, 'brain', 'shots');
  fs.mkdirSync(trustedSub, { recursive: true });
  fs.writeFileSync(path.join(trustedSub, 'ok.png'), VALID_PNG);

  const trustedStateLink = path.join(base, 'trusted-state-link');
  linkDir(trustedRealState, trustedStateLink);

  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = trustedStateLink;
  t.after(() => {
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
  });

  const allowedImg = path.join(trustedStateLink, 'brain', 'shots', 'ok.png');
  const readAllowed = await mediaPreview.readLocalMediaSlice(allowedImg);
  assert.equal(readAllowed.ok, true);
  assert.equal(readAllowed.kind, 'image');
  assert.equal(readAllowed.mime, 'image/png');

  const siblingAllowed = await mediaPreview.listSiblingMedia(allowedImg);
  assert.equal(siblingAllowed.ok, true);
  assert.equal(siblingAllowed.items.length, 1);
  assert.equal(siblingAllowed.items[0].name, 'ok.png');
});

test('R8-08: createVideoTicket reuses live ticket and HTTP port for repeated/concurrent requests of same media file without evicting active stream', async (t) => {
  const base = makeTempDir('r808-video-');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const videoPath = path.join(base, 'clip.mp4');
  fs.writeFileSync(videoPath, VALID_MP4);
  const originA = 'http://127.0.0.1:4510';
  const originB = 'http://127.0.0.1:4511';

  const first = await mediaPreview.readLocalMediaSlice(videoPath, { origin: originA });
  assert.equal(first.ok, true);
  assert.equal(first.kind, 'video');
  t.after(() => mediaPreview.releaseMediaTicket(first.ticket));

  const concurrent = await Promise.all(
    Array.from({ length: 12 }, () => mediaPreview.readLocalMediaSlice(videoPath, { origin: originA }))
  );
  for (const res of concurrent) {
    assert.equal(res.ok, true);
    assert.equal(res.kind, 'video');
    assert.equal(res.ticket, first.ticket);
    assert.equal(res.url, first.url);
  }

  for (let i = 0; i < 10; i++) {
    const again = await mediaPreview.readLocalMediaSlice(videoPath, { origin: originA });
    assert.equal(again.ticket, first.ticket);
    assert.equal(again.url, first.url);
  }

  const streamRes = await fetch(first.url, {
    headers: { Origin: originA, Range: 'bytes=4-11' }
  });
  assert.equal(streamRes.status, 206);
  assert.equal(await streamRes.text(), 'ftypisom');

  const otherOrigin = await mediaPreview.readLocalMediaSlice(videoPath, { origin: originB });
  t.after(() => mediaPreview.releaseMediaTicket(otherOrigin.ticket));
  assert.equal(otherOrigin.ok, true);
  assert.notEqual(otherOrigin.ticket, first.ticket);
  assert.notEqual(otherOrigin.url, first.url);
  assert.equal((await fetch(otherOrigin.url, { headers: { Origin: originA } })).status, 403);
  assert.equal((await fetch(otherOrigin.url, { headers: { Origin: originB, Range: 'bytes=4-7' } })).status, 206);

  const updatedBuf = Buffer.concat([VALID_MP4, Buffer.alloc(128, 0x42)]);
  fs.writeFileSync(videoPath, updatedBuf);
  const bumpedTime = new Date(Date.now() + 2000);
  fs.utimesSync(videoPath, bumpedTime, bumpedTime);

  const refreshed = await mediaPreview.readLocalMediaSlice(videoPath, { origin: originA });
  t.after(() => mediaPreview.releaseMediaTicket(refreshed.ticket));
  assert.equal(refreshed.ok, true);
  assert.notEqual(refreshed.ticket, first.ticket);
  assert.notEqual(refreshed.url, first.url);
  await assert.rejects(fetch(first.url, { headers: { Origin: originA, Range: 'bytes=0-3' } }));

  const refreshedRes = await fetch(refreshed.url, {
    headers: { Origin: originA, Range: 'bytes=4-11' }
  });
  assert.equal(refreshedRes.status, 206);
  assert.equal(await refreshedRes.text(), 'ftypisom');
});

test('R8-09: collectRegisteredWorkspaceRoots forwards homeDir, tmpDir, and unsafeRoots options to isUnsafeWorkspaceRoot', (t) => {
  const base = makeTempDir('r809-roots-');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const customHome = path.join(base, 'custom-home');
  const customTmp = path.join(base, 'custom-tmp');
  const customUnsafe = path.join(base, 'custom-unsafe');
  const unsafeChild = path.join(customUnsafe, 'nested-project');
  const safeProject = path.join(base, 'safe-project');
  fs.mkdirSync(customHome, { recursive: true });
  fs.mkdirSync(customTmp, { recursive: true });
  fs.mkdirSync(unsafeChild, { recursive: true });
  fs.mkdirSync(safeProject, { recursive: true });

  const filtered = wsFs.collectRegisteredWorkspaceRoots({
    workspaceRoots: [customHome, customTmp, customUnsafe, unsafeChild, safeProject],
    useCollectorRoots: false,
    homeDir: customHome,
    tmpDir: customTmp,
    unsafeRoots: [customUnsafe]
  });

  assert.equal(filtered.length, 1);
  assert.equal(
    path.relative(fs.realpathSync(safeProject), fs.realpathSync(filtered[0].realPath)),
    ''
  );
});

test('R8-09: allowLocalReadOnly blocks sensitive credential paths, private keys, junction-aliased credential dirs, and leaf symlinks', async (t) => {
  const base = makeTempDir('r809-sens-');
  t.after(() => {
    wsFs.closeHtmlPreviewServer();
    fs.rmSync(base, { recursive: true, force: true });
  });

  const wsRoot = path.join(base, 'workspace');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(wsRoot, { recursive: true });
  fs.mkdirSync(path.join(outside, '.ssh'), { recursive: true });
  fs.mkdirSync(path.join(outside, '.aws'), { recursive: true });
  fs.mkdirSync(path.join(outside, '.gnupg'), { recursive: true });
  fs.mkdirSync(path.join(outside, 'app'), { recursive: true });

  const sensitiveFiles = [
    path.join(outside, '.ssh', 'id_rsa'),
    path.join(outside, '.ssh', 'id_ed25519'),
    path.join(outside, '.ssh', 'config'),
    path.join(outside, '.aws', 'credentials'),
    path.join(outside, '.gnupg', 'secring.gpg'),
    path.join(outside, '.npmrc'),
    path.join(outside, '.netrc'),
    path.join(outside, 'app', '.env'),
    path.join(outside, 'app', '.env.production'),
    path.join(outside, 'app', 'tls.pem'),
    path.join(outside, 'app', 'private.key'),
    path.join(outside, 'app', 'id_rsa'),
    path.join(outside, 'app', 'id_ed25519')
  ];
  for (const f of sensitiveFiles) {
    fs.writeFileSync(f, 'SENSITIVE_SECRET_VALUE', 'utf8');
  }

  const opts = { workspaceRoots: [wsRoot], useCollectorRoots: false };
  for (const f of sensitiveFiles) {
    const res = wsFs.readWorkspaceFile({ path: f, allowLocalReadOnly: true }, opts);
    assert.equal(res.ok, false, `expected sensitive file blocked: ${f}`);
    assert.equal(res.errorCode, 'sensitive_path_blocked', `expected sensitive_path_blocked for ${f}`);
  }

  const sshJunction = path.join(outside, 'harmless-folder');
  linkDir(path.join(outside, '.ssh'), sshJunction);
  const viaJunction = wsFs.readWorkspaceFile({ path: path.join(sshJunction, 'config'), allowLocalReadOnly: true }, opts);
  assert.equal(viaJunction.ok, false);
  assert.equal(viaJunction.errorCode, 'sensitive_path_blocked');

  const htmlInSsh = path.join(outside, '.ssh', 'leak.html');
  fs.writeFileSync(htmlInSsh, '<h1>leak</h1>', 'utf8');
  const htmlBlocked = await wsFs.createHtmlPreviewTicket(htmlInSsh, {
    ...opts,
    allowLocalReadOnly: true
  });
  assert.equal(htmlBlocked.ok, false);
  assert.equal(htmlBlocked.errorCode, 'sensitive_path_blocked');

  const safeDoc = path.join(outside, 'app', 'readme.txt');
  fs.writeFileSync(safeDoc, 'public-content', 'utf8');
  const okRead = wsFs.readWorkspaceFile({ path: safeDoc, allowLocalReadOnly: true }, opts);
  assert.equal(okRead.ok, true);
  assert.equal(okRead.content, 'public-content');
  assert.equal(okRead.editable, false);

  const leafLinkTarget = path.join(outside, 'app', 'id_rsa');
  const leafLinkPath = path.join(outside, 'app', 'innocent.txt');
  const fakeFsWithLeafSymlink = Object.assign(Object.create(fs), {
    lstatSync(p) {
      if (path.relative(p, leafLinkPath) === '') {
        return {
          isSymbolicLink: () => true,
          isFile: () => false,
          isDirectory: () => false
        };
      }
      return fs.lstatSync(p);
    },
    readlinkSync(p) {
      if (path.relative(p, leafLinkPath) === '') return leafLinkTarget;
      return fs.readlinkSync(p);
    }
  });
  const leafBlocked = wsFs.readWorkspaceFile(
    { path: leafLinkPath, allowLocalReadOnly: true },
    { ...opts, fsImpl: fakeFsWithLeafSymlink }
  );
  assert.equal(leafBlocked.ok, false);
  assert.equal(leafBlocked.errorCode, 'symlink_unsafe');

  const leafHtmlPath = path.join(outside, 'app', 'innocent.html');
  const fakeFsWithLeafHtml = Object.assign(Object.create(fs), {
    lstatSync(p) {
      if (path.relative(p, leafHtmlPath) === '') {
        return {
          isSymbolicLink: () => true,
          isFile: () => false,
          isDirectory: () => false
        };
      }
      return fs.lstatSync(p);
    },
    readlinkSync(p) {
      if (path.relative(p, leafHtmlPath) === '') return htmlInSsh;
      return fs.readlinkSync(p);
    }
  });
  const leafHtmlBlocked = await wsFs.createHtmlPreviewTicket(leafHtmlPath, {
    ...opts,
    allowLocalReadOnly: true,
    fsImpl: fakeFsWithLeafHtml
  });
  assert.equal(leafHtmlBlocked.ok, false);
  assert.equal(leafHtmlBlocked.errorCode, 'symlink_unsafe');
});

test('R8-09: idle htmlPreviewServer automatically closes when all preview tickets expire to zero and restarts cleanly on demand', async (t) => {
  const base = makeTempDir('r809-html-reap-');
  t.after(() => {
    wsFs.closeHtmlPreviewServer();
    fs.rmSync(base, { recursive: true, force: true });
  });

  const page = path.join(base, 'index.html');
  fs.writeFileSync(page, '<!doctype html><html><body><p>hello</p></body></html>', 'utf8');

  const t1 = await wsFs.createHtmlPreviewTicket(page, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    ticketTtlMs: 250
  });
  assert.equal(t1.ok, true);
  assert.equal(wsFs.isHtmlPreviewServerRunning(), true);
  assert.equal(wsFs.getHtmlPreviewTicketCount(), 1);

  const okRes = await fetch(t1.url);
  assert.equal(okRes.status, 200);

  await new Promise((r) => setTimeout(r, 420));

  assert.equal(wsFs.getHtmlPreviewTicketCount(), 0);
  assert.equal(wsFs.isHtmlPreviewServerRunning(), false);
  await assert.rejects(fetch(t1.url));

  const t2 = await wsFs.createHtmlPreviewTicket(page, {
    allowLocalReadOnly: true,
    useCollectorRoots: false,
    ticketTtlMs: 5000
  });
  assert.equal(t2.ok, true);
  assert.equal(wsFs.isHtmlPreviewServerRunning(), true);
  const res2 = await fetch(t2.url);
  assert.equal(res2.status, 200);
  wsFs.releaseHtmlPreviewTicket(t2.token);
});
