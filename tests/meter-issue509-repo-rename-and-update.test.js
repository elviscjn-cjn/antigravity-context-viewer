'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const {
  isOfficialAssetDownloadUrl,
  parseExpandedAssetsHtml,
  parseLatestReleaseHtml,
  parseReleasesAtom
} = require(path.join(rootDir, 'lib', 'meter-collector.js'));
const core = require(path.join(rootDir, 'lib', 'meter-core.js'));
const portalMod = require(path.join(rootDir, 'src', 'renderer', 'quick-issue-pr-portal.js'));
const communityMod = require(path.join(rootDir, 'lib', 'meter-community-submit.js'));
const starMod = require(path.join(rootDir, 'lib', 'meter-star-badge.js'));

test('Issue #509: isOfficialAssetDownloadUrl accepts both elvisc06 and legacy elviscjn-cjn release assets while rejecting untrusted repos', () => {
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.17/checksums.txt',
      'checksums.txt',
      'v1.1.17'
    ),
    true
  );
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.17/antigravity-context-viewer_1.1.17_windows_amd64.zip',
      'antigravity-context-viewer_1.1.17_windows_amd64.zip',
      'v1.1.17'
    ),
    true
  );
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v1.1.16/checksums.txt',
      'checksums.txt',
      'v1.1.16'
    ),
    true
  );
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/evil-actor/antigravity-context-viewer/releases/download/v1.1.17/checksums.txt',
      'checksums.txt',
      'v1.1.17'
    ),
    false
  );
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/elvisc06/other-repo/releases/download/v1.1.17/checksums.txt',
      'checksums.txt',
      'v1.1.17'
    ),
    false
  );
  assert.equal(
    isOfficialAssetDownloadUrl(
      'https://github.com/elvisc06/antigravity-context-viewer/releases/download/v1.1.17/../checksums.txt',
      'checksums.txt',
      'v1.1.17'
    ),
    false
  );
});

test('Issue #509: external URL whitelists in meter-core and quick-issue-pr-portal accept both elvisc06 and elviscjn-cjn', () => {
  assert.equal(core.isValidExternalUrl('https://github.com/elvisc06/antigravity-context-viewer'), true);
  assert.equal(core.isValidExternalUrl('https://github.com/elvisc06/antigravity-context-viewer/issues/509'), true);
  assert.equal(core.isValidExternalUrl('https://github.com/elviscjn-cjn/antigravity-context-viewer/releases'), true);
  assert.equal(core.isValidExternalUrl('https://github.com/someone-else/antigravity-context-viewer'), false);

  if (typeof portalMod?.isSafeHttpsUrl === 'function') {
    assert.equal(portalMod.isSafeHttpsUrl('https://github.com/elvisc06/antigravity-context-viewer/issues/new'), true);
    assert.equal(portalMod.isSafeHttpsUrl('https://github.com/elviscjn-cjn/antigravity-context-viewer/compare'), true);
    assert.equal(portalMod.isSafeHttpsUrl('https://github.com/someone-else/antigravity-context-viewer'), false);
  }
});

test('Issue #509: community feed and star badge follow HTTP 301 redirects to /repositories/1079825753 and match elvisc06', async () => {
  communityMod.clearCommunityLoungeFeedCache();
  if (typeof starMod.clearStarBadgeRequestCaches === 'function') starMod.clearStarBadgeRequestCaches();

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname.startsWith('/repos/elvisc06/antigravity-context-viewer') || u.pathname.startsWith('/repos/elviscjn-cjn/antigravity-context-viewer')) {
      const matchedPrefix = u.pathname.startsWith('/repos/elvisc06/antigravity-context-viewer') ? '/repos/elvisc06/antigravity-context-viewer' : '/repos/elviscjn-cjn/antigravity-context-viewer';
      const rest = u.pathname.slice(matchedPrefix.length);
      res.writeHead(301, {
        Location: `http://127.0.0.1:${server.address().port}/repositories/1079825753${rest}${u.search}`
      });
      res.end(JSON.stringify({ message: 'Moved Permanently' }));
      return;
    }
    if (u.pathname === '/repositories/1079825753') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer', stargazers_count: 3560 }));
      return;
    }
    if (u.pathname === '/repositories/1079825753/issues') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          number: 509,
          title: '[Feedback] 1.16无法更新',
          state: 'open',
          user: { login: 'jasonslg' },
          author_association: 'NONE',
          comments: 1,
          created_at: '2026-12-24T02:15:00Z',
          updated_at: '2026-12-24T02:16:00Z',
          html_url: 'https://github.com/elvisc06/antigravity-context-viewer/issues/509',
          body: '更新失败'
        }
      ]));
      return;
    }
    if (u.pathname === '/repositories/1079825753/issues/161') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        number: 161,
        title: '留言板',
        state: 'open',
        user: { login: 'elvisc06' },
        author_association: 'OWNER',
        comments: 0,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-24T00:00:00Z',
        html_url: 'https://github.com/elvisc06/antigravity-context-viewer/issues/161',
        body: '欢迎讨论'
      }));
      return;
    }
    if (u.pathname === '/repositories/1079825753/pulls' || u.pathname === '/repositories/1079825753/issues/comments') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (u.pathname === '/users/supporter-alice/starred') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          starred_at: '2026-12-23T12:00:00Z',
          repo: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer' }
        }
      ]));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const apiBase = `http://127.0.0.1:${server.address().port}`;
    const feedRes = await communityMod.fetchCommunityLoungeFeed({ mode: 'index', force: true }, { apiBase });
    assert.equal(feedRes.ok, true);
    assert.ok(Array.isArray(feedRes.threads) && feedRes.threads.some((t) => t.number === 509));

    const os = require('node:os');
    const fs = require('node:fs');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-509-star-'));
    try {
      let savedBadge = null;
      const verifyRes = await starMod.verifyStarBadgeAsync(
        { username: 'supporter-alice' },
        {
          apiBaseUrl: apiBase,
          sealDir: tmpDir,
          skipGhDetect: true,
          isAuthorMachine: false,
          readStarBadge: () => savedBadge || {},
          writeStarBadge: (next) => { savedBadge = next; }
        }
      );
      assert.equal(verifyRes.ok, true);
      assert.ok(Number.isInteger(verifyRes.badgeNumber) && verifyRes.badgeNumber >= 1);

      const spoofNew = await starMod.verifyStarBadgeAsync(
        { username: 'elvisc06' },
        { apiBaseUrl: apiBase, sealDir: fs.mkdtempSync(path.join(os.tmpdir(), 'acv-509-s1-')), skipGhDetect: true, isAuthorMachine: false }
      );
      assert.equal(spoofNew.ok, false);
      assert.equal(spoofNew.reason, 'reserved_author');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Issue #509: web fallback parsers accept both elvisc06 and legacy elviscjn-cjn release URLs while rejecting untrusted repos', () => {
  const expandedHtml = [
    '<a href="/elvisc06/antigravity-context-viewer/releases/download/v1.1.32/checksums.txt">checksums.txt</a>',
    '<a href="/elvisc06/antigravity-context-viewer/releases/download/v1.1.32/antigravity-context-viewer_1.1.32_windows_amd64.zip">win</a>',
    '<a href="/elviscjn-cjn/antigravity-context-viewer/releases/download/v1.1.32/antigravity-context-viewer_1.1.32_native-plugin.zip">legacy</a>',
    '<a href="/evil-actor/antigravity-context-viewer/releases/download/v1.1.32/checksums.txt">evil</a>',
    '<a href="/elvisc06/antigravity-context-viewer/releases/download/v1.1.31/checksums.txt">wrong-tag</a>'
  ].join('\n');
  const assets = parseExpandedAssetsHtml(expandedHtml, 'v1.1.32');
  assert.equal(assets.length, 3);
  assert.deepEqual(
    assets.map(a => a.name),
    [
      'checksums.txt',
      'antigravity-context-viewer_1.1.32_windows_amd64.zip',
      'antigravity-context-viewer_1.1.32_native-plugin.zip'
    ]
  );

  const latestByFinalUrl = parseLatestReleaseHtml('', 'https://github.com/elvisc06/antigravity-context-viewer/releases/tag/v1.1.32');
  assert.equal(latestByFinalUrl[0].tag_name, 'v1.1.32');

  const latestByHtml = parseLatestReleaseHtml(
    '<a href="/elvisc06/antigravity-context-viewer/releases/tag/v1.1.32">v1.1.32</a>',
    ''
  );
  assert.equal(latestByHtml[0].tag_name, 'v1.1.32');

  assert.throws(
    () => parseLatestReleaseHtml(
      '<a href="/evil-actor/antigravity-context-viewer/releases/tag/v1.1.32">evil</a>',
      'https://github.com/evil-actor/antigravity-context-viewer/releases/tag/v1.1.32'
    ),
    /releases\/latest/
  );

  const atomXml = [
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <entry>',
    '    <id>tag:github.com,2008:Repository/1079825753/release-tag-fallback</id>',
    '    <link rel="alternate" type="text/html" href="https://github.com/elvisc06/antigravity-context-viewer/releases/tag/v1.1.32"/>',
    '    <title>Release Notes</title>',
    '    <updated>2026-12-24T12:00:00Z</updated>',
    '  </entry>',
    '</feed>'
  ].join('\n');
  const atomReleases = parseReleasesAtom(atomXml);
  assert.equal(atomReleases.length, 1);
  assert.equal(atomReleases[0].tag_name, 'v1.1.32');
});
