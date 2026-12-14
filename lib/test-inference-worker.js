'use strict';
const { createCloudCodeContextProxy } = require('./cloudcode-proxy');
const { readConfig } = require('./custom-models');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function start() {
  process.once('disconnect', () => process.exit(0));
  const proxy = createCloudCodeContextProxy({ customModels: readConfig(), fixedEndpoint: true });
  const state = await proxy.applyConfig({ enabled: true, syncLs: false, skipProbe: true });
  const file = path.join(os.homedir(), '.gemini/config/context-viewer-models.json');
  fs.watchFile(file, { persistent: false, interval: 1000 }, () => {
    try { proxy.updateCustomModels(readConfig()); }
    catch { proxy.updateCustomModels({}); }
  });
  process.send(state.localUrl);
}
if (process.send) start().catch(() => process.exit(1));
