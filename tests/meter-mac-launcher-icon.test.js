'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { installNativeMacLauncherApp } = require('../lib/launcher-config');
const { installMacDockLauncher } = require('../lib/autostart');
const { createStandaloneNoTunLauncher } = require('../lib/meter-proxy');

test('native macOS launcher copies icon.icns into AppIcon.icns before codesign and refreshes LaunchServices when icon was missing', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mac-icon-native-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const hostApp = path.join(tmpDir, 'Antigravity.app');
  const hostMacOs = path.join(hostApp, 'Contents', 'MacOS');
  const hostResources = path.join(hostApp, 'Contents', 'Resources');
  fs.mkdirSync(hostMacOs, { recursive: true });
  fs.mkdirSync(hostResources, { recursive: true });

  const execPath = path.join(hostMacOs, 'Antigravity');
  fs.writeFileSync(execPath, '#!/bin/sh\n', { mode: 0o755 });
  const expectedIconBytes = Buffer.from('icns-mock-payload-icon-icns');
  fs.writeFileSync(path.join(hostResources, 'icon.icns'), expectedIconBytes);

  const outDir = path.join(tmpDir, 'Applications');
  const events = [];
  let iconPresentAtCodesign = false;

  const res = installNativeMacLauncherApp({
    execPath,
    macLauncherDir: outDir,
    homeDir: tmpDir,
    allowInTest: true,
    cdpEnabled: true,
    _execFileSync: (file, args) => {
      events.push({ file, args });
      if (file === 'codesign') {
        const iconDest = path.join(outDir, 'Antigravity (Context Viewer).app', 'Contents', 'Resources', 'AppIcon.icns');
        iconPresentAtCodesign = fs.existsSync(iconDest) && fs.readFileSync(iconDest).equals(expectedIconBytes);
      }
      return { status: 0 };
    }
  });

  assert.equal(res.ok, true);
  const targetIcon = path.join(res.appPath, 'Contents', 'Resources', 'AppIcon.icns');
  assert.equal(fs.existsSync(targetIcon), true, 'AppIcon.icns should be copied from host icon.icns');
  assert.equal(fs.readFileSync(targetIcon).equals(expectedIconBytes), true, 'copied icon bytes should match source icon.icns');
  assert.equal(iconPresentAtCodesign, true, 'AppIcon.icns must be written before codesign runs');

  const codesignIdx = events.findIndex(e => e.file === 'codesign');
  const lsregisterIdx = events.findIndex(e => String(e.file).endsWith('lsregister'));
  assert.ok(codesignIdx >= 0, 'codesign should be invoked');
  assert.ok(lsregisterIdx > codesignIdx, 'lsregister should refresh icon cache after codesign when icon was previously missing');
  assert.deepEqual(events[lsregisterIdx].args, ['-f', res.appPath]);
});

test('all three macOS app builders follow icon.icns -> electron.icns -> AppIcon.icns lookup order', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mac-icon-order-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const hostApp = path.join(tmpDir, 'Antigravity.app');
  const hostMacOs = path.join(hostApp, 'Contents', 'MacOS');
  const hostResources = path.join(hostApp, 'Contents', 'Resources');
  fs.mkdirSync(hostMacOs, { recursive: true });
  fs.mkdirSync(hostResources, { recursive: true });

  const execPath = path.join(hostMacOs, 'Antigravity');
  fs.writeFileSync(execPath, '#!/bin/sh\n', { mode: 0o755 });
  const electronIconBytes = Buffer.from('icns-electron-fallback');
  const appIconBytes = Buffer.from('icns-appicon-last');
  fs.writeFileSync(path.join(hostResources, 'electron.icns'), electronIconBytes);
  fs.writeFileSync(path.join(hostResources, 'AppIcon.icns'), appIconBytes);

  const noopExec = () => ({ status: 0 });

  const nativeRes = installNativeMacLauncherApp({
    execPath,
    macLauncherDir: path.join(tmpDir, 'out-native'),
    homeDir: tmpDir,
    allowInTest: true,
    _execFileSync: noopExec
  });
  assert.equal(
    fs.readFileSync(path.join(nativeRes.appPath, 'Contents', 'Resources', 'AppIcon.icns')).equals(electronIconBytes),
    true,
    'native launcher should prefer electron.icns over AppIcon.icns when icon.icns is absent'
  );

  const noTunRes = createStandaloneNoTunLauncher({
    platform: 'darwin',
    exePath: execPath,
    outputDir: path.join(tmpDir, 'out-notun'),
    desktopDir: path.join(tmpDir, 'out-notun-desktop'),
    proxyUrl: 'http://127.0.0.1:7890',
    createShortcut: true,
    _execFileSync: noopExec
  });
  assert.equal(noTunRes.ok, true);
  assert.equal(
    fs.readFileSync(path.join(noTunRes.shortcutPath, 'Contents', 'Resources', 'AppIcon.icns')).equals(electronIconBytes),
    true,
    'no-tun launcher should prefer electron.icns over AppIcon.icns when icon.icns is absent'
  );

  const dockRes = installMacDockLauncher({
    platform: 'darwin',
    homeDir: tmpDir,
    outDir: path.join(tmpDir, 'out-dock'),
    sourceAppPath: hostApp,
    allowNonIsolatedInTest: true,
    execFileSyncImpl: noopExec
  });
  assert.equal(dockRes.ok, true);
  assert.equal(
    fs.readFileSync(path.join(dockRes.appPath, 'Contents', 'Resources', 'AppIcon.icns')).equals(electronIconBytes),
    true,
    'dock launcher should prefer electron.icns over AppIcon.icns when icon.icns is absent'
  );
});
