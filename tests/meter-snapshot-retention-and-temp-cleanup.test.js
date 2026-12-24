'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  DEFAULT_SNAPSHOT_RETENTION_LIMIT,
  pruneSnapshotsDir
} = require('../lib/modular-installer');

test('1. pruneSnapshotsDir: keeps latest N preinstall/prerestore snapshots, preserves keepPath & unrelated files, rejects non-snapshots dirs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-snap-prune-'));
  try {
    const snapshotsDir = path.join(root, 'backups', 'snapshots');
    fs.mkdirSync(snapshotsDir, { recursive: true });

    const baseTimeSec = Math.floor(Date.now() / 1000) - 1000;
    const snapNames = [
      'app-2.43.1-preinstall-20260101-100001-11111111.asar',
      'app-2.43.1-preinstall-20260101-100002-22222222.asar',
      'app-2.43.1-prerestore-20260101-100003-33333333.asar',
      'app-2.43.1-preinstall-20260101-100004-44444444.asar',
      'app-2.43.1-prerestore-20260101-100005-55555555.asar',
      'app-2.43.1-preinstall-20260101-100006-66666666.asar',
      'app-2.43.1-preinstall-20260101-100007-77777777.asar'
    ];
    for (let i = 0; i < snapNames.length; i += 1) {
      const p = path.join(snapshotsDir, snapNames[i]);
      fs.writeFileSync(p, `snap-${i}`, 'utf8');
      fs.utimesSync(p, baseTimeSec + i * 10, baseTimeSec + i * 10);
    }

    // Unrelated files & base backup inside snapshots dir must NEVER be touched
    const baseBackupLike = path.join(snapshotsDir, 'app-2.43.1-base-backup.asar');
    const noteFile = path.join(snapshotsDir, 'README.txt');
    const subDir = path.join(snapshotsDir, 'app-2.43.1-preinstall-dir.asar');
    fs.writeFileSync(baseBackupLike, 'base', 'utf8');
    fs.writeFileSync(noteFile, 'note', 'utf8');
    fs.mkdirSync(subDir);

    // Non-snapshots directory must be rejected safely (0 scanned, 0 removed)
    const wrongDir = path.join(root, 'backups', 'other');
    fs.mkdirSync(wrongDir, { recursive: true });
    const wrongFile = path.join(wrongDir, 'app-2.43.1-preinstall-20260101-100000-00000000.asar');
    fs.writeFileSync(wrongFile, 'keep-me', 'utf8');
    const wrongRes = pruneSnapshotsDir(wrongDir, { maxKeep: 1 });
    assert.equal(wrongRes.scanned, 0);
    assert.equal(wrongRes.removed, 0);
    assert.equal(fs.existsSync(wrongFile), true);

    // Keep oldest snapshot explicitly via keepPath while pruning to maxKeep = 3
    const oldestPath = path.join(snapshotsDir, snapNames[0]);
    const res = pruneSnapshotsDir(snapshotsDir, { maxKeep: 3, keepPath: oldestPath });
    assert.equal(DEFAULT_SNAPSHOT_RETENTION_LIMIT, 5);
    assert.equal(res.scanned, 7);
    assert.equal(res.kept, 4); // 3 newest + 1 protected keepPath
    assert.equal(res.removed, 3);
    assert.equal(res.failed, 0);

    // Protected oldest + 3 newest remain; middle 3 (indices 1, 2, 3) removed
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[0])), true, 'Protected keepPath must survive pruning');
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[1])), false);
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[2])), false);
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[3])), false);
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[4])), true);
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[5])), true);
    assert.equal(fs.existsSync(path.join(snapshotsDir, snapNames[6])), true);

    // Unrelated files & directory untouched
    assert.equal(fs.existsSync(baseBackupLike), true);
    assert.equal(fs.existsSync(noteFile), true);
    assert.equal(fs.existsSync(subDir), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('2. pruneSnapshotsDir: respects AG_METER_MAX_SNAPSHOTS env fallback and ignores symlinks & invalid limits', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-snap-env-'));
  const prevEnv = process.env.AG_METER_MAX_SNAPSHOTS;
  try {
    const snapshotsDir = path.join(root, 'snapshots');
    fs.mkdirSync(snapshotsDir, { recursive: true });
    const baseTimeSec = Math.floor(Date.now() / 1000) - 500;
    for (let i = 0; i < 6; i += 1) {
      const p = path.join(snapshotsDir, `app-2.43.1-preinstall-20260102-10000${i}-aaaaaaaa.asar`);
      fs.writeFileSync(p, `s-${i}`, 'utf8');
      fs.utimesSync(p, baseTimeSec + i * 10, baseTimeSec + i * 10);
    }

    // Invalid env falls back to DEFAULT_SNAPSHOT_RETENTION_LIMIT (5)
    process.env.AG_METER_MAX_SNAPSHOTS = '0';
    const rDefault = pruneSnapshotsDir(snapshotsDir);
    assert.equal(rDefault.kept, 5);
    assert.equal(rDefault.removed, 1);

    // Valid env limit (2) trims remaining 5 down to 2
    process.env.AG_METER_MAX_SNAPSHOTS = '2';
    const rEnv = pruneSnapshotsDir(snapshotsDir);
    assert.equal(rEnv.kept, 2);
    assert.equal(rEnv.removed, 3);

    // Mock rawFs verifying symlink entry is skipped without unlink
    let unlinked = [];
    const mockRes = pruneSnapshotsDir(snapshotsDir, {
      maxKeep: 1,
      rawFs: {
        readdirSync: () => [
          'app-2.43.1-preinstall-20260102-100001-11111111.asar',
          'app-2.43.1-preinstall-20260102-100002-22222222.asar'
        ],
        lstatSync: (p) => ({
          isFile: () => true,
          isSymbolicLink: () => p.includes('11111111'),
          mtimeMs: p.includes('11111111') ? 1000 : 2000
        }),
        unlinkSync: (p) => { unlinked.push(p); }
      }
    });
    assert.equal(mockRes.scanned, 1);
    assert.equal(mockRes.removed, 0);
    assert.deepEqual(unlinked, []);
  } finally {
    if (prevEnv === undefined) delete process.env.AG_METER_MAX_SNAPSHOTS;
    else process.env.AG_METER_MAX_SNAPSHOTS = prevEnv;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('3. isolateTestProfile automatically cleans up its acv-profile-* temp directory on process exit', () => {
  const probeScript = [
    "const { isolateTestProfile } = require('./tests/isolated-profile');",
    'const profile = isolateTestProfile();',
    'console.log(profile.homeDir);'
  ].join('\n');
  const res = spawnSync(process.execPath, ['-e', probeScript], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const createdDir = String(res.stdout || '').trim().split(/\r?\n/).pop();
  assert.ok(createdDir && path.basename(createdDir).startsWith('acv-profile-'), `Expected acv-profile-* path, got: ${createdDir}`);
  assert.equal(fs.existsSync(createdDir), false, `Isolated profile temp dir must be cleaned on exit: ${createdDir}`);
});
