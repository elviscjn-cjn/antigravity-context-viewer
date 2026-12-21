'use strict';

const { isolatedIdeOptions } = require('./isolated-profile');

// Use a fresh authenticated server and a fake Electron sender. Never attach to a running hub.
async function testBridges(t, profile, opts = {}) {
  const { registerMeterIpcHandlers } = require('../lib/meter-main');
  const { createIdeBridge } = require('../lib/ide-bridge');
  const { createLiveRequestHandler } = require('../lib/live-host');
  const handlers = new Map();
  registerMeterIpcHandlers({ handle: (name, fn) => handlers.set(name, fn) });
  const origin = 'http://127.0.0.1:4455';
  const mainFrame = { url: origin + '/chat' };
  const ipc = (route, payload, frame = mainFrame) =>
    handlers.get('context-meter:' + route.slice(1))({ senderFrame: frame, sender: { mainFrame } }, payload);
  const ide = createIdeBridge({ ...isolatedIdeOptions(profile.homeDir), ...opts });
  const secret = require('node:crypto').randomBytes(32).toString('hex');
  const server = require('node:http').createServer(createLiveRequestHandler({
    secret, getAllowedOrigins: () => new Set([origin]), ...opts
  }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const live = (route, payload, headers = {}) => fetch('http://127.0.0.1:' + server.address().port + route, {
    method: 'POST', body: JSON.stringify(payload),
    headers: { Origin: origin, 'X-AG-Context-Token': secret, ...headers }
  });
  return { ipc, ide, live, origin };
}

module.exports = { testBridges };
