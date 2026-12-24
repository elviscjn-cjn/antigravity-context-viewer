'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const registeredProfiles = new Map();
let profileCleanupHooked = false;

function cleanupRegisteredProfiles() {
  for (const [dir, expectedParent] of registeredProfiles.entries()) {
    try {
      const resolved = path.resolve(dir);
      if (path.dirname(resolved).toLowerCase() !== expectedParent) continue;
      if (!path.basename(resolved).startsWith('acv-profile-')) continue;
      fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    } catch { /* Best-effort cleanup on process exit. */ }
  }
  registeredProfiles.clear();
}

function registerProfileCleanup(homeDir, parentDir) {
  registeredProfiles.set(homeDir, path.resolve(parentDir).toLowerCase());
  if (!profileCleanupHooked) {
    profileCleanupHooked = true;
    process.once('exit', cleanupRegisteredProfiles);
  }
}

function isolateTestProfile() {
  const baseTmp = os.tmpdir();
  const homeDir = fs.mkdtempSync(path.join(baseTmp, 'acv-profile-'));
  registerProfileCleanup(homeDir, baseTmp);
  const stateDir = path.join(homeDir, 'state');
  const agDir = path.join(homeDir, '.gemini', 'antigravity');
  const geminiMdPath = path.join(homeDir, '.gemini', 'GEMINI.md');
  Object.assign(process.env, {
    HOME: homeDir, USERPROFILE: homeDir, APPDATA: path.join(homeDir, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(homeDir, 'AppData', 'Local'), AG_DIR: agDir,
    AG_METER_STATE_DIR: stateDir, AG_CONTEXT_VIEWER_STATE_DIR: stateDir,
    AG_METER_CUSTOM_MODELS_FILE: path.join(homeDir, '.gemini', 'config', 'context-viewer-models.json'),
    AG_METER_GEMINI_CONFIG_DIR: path.join(homeDir, '.gemini', 'config'),
    AG_METER_GEMINI_MD_PATH: geminiMdPath, GEMINI_MD_PATH: geminiMdPath
  });
  fs.mkdirSync(process.env.APPDATA, { recursive: true });
  fs.mkdirSync(process.env.LOCALAPPDATA, { recursive: true });
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  return { homeDir, stateDir, agDir, geminiMdPath };
}

function isolatedIdeOptions(tmpDir) {
  return {
    daemonDir: tmpDir, homeDir: tmpDir, geminiMdPath: path.join(tmpDir, '.gemini', 'GEMINI.md'),
    discoverLiveDaemonHubs: () => [], inspectProcessCommandLines: () => []
  };
}

module.exports = { isolateTestProfile, isolatedIdeOptions };
