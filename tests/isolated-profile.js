'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Call before loading any host modules. Some of them resolve the home directory at import time.
function isolateTestProfile() {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-profile-'));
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
