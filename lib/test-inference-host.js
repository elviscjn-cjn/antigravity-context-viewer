'use strict';
const { fork } = require('node:child_process');
const path = require('node:path');
let ready;
function launch() {
  const child = fork(path.join(process.resourcesPath, 'cv-runtime', 'test-inference-worker.js'), [], {
    execPath: require('./node-path.json'),
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(Error('Local model service timed out'));
    }, 12000);
    child.once('message', url => {
      clearTimeout(timer);
      if (/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) resolve(url);
      else { child.kill(); reject(Error('Invalid local endpoint')); }
    });
    function exit() {
      clearTimeout(timer);
      ready = undefined;
      reject(Error('Local model service unavailable'));
    }
    child.once('error', exit);
    child.once('exit', exit);
  });
}
exports.endpoint = () => ready ||= launch();

require('electron').ipcMain.on('cv:role-ids', event => {
  let roles = null;
  try {
    const url = new URL(event.senderFrame.url);
    if (event.senderFrame !== event.sender.mainFrame || url.hostname !== '127.0.0.1' || url.protocol !== 'http:') return;
    const models = require(path.join(process.resourcesPath, 'cv-runtime/custom-models.js'));
    const input = { flags: [{ name: 'orchestrator-model-roles', stringValue: '{"orchestrators":[],"executors":[]}' }] };
    const output = models.createModels(models.readConfig()).rewrite(JSON.stringify(input), true);
    roles = JSON.parse(JSON.parse(output).flags[0].stringValue);
  } catch { /* Keep native roles when settings are unavailable. */ }
  finally { event.returnValue = roles; }
});

require('electron').ipcMain.on('cv:model-labels', event => {
  let labels=[];
  try {
    const url=new URL(event.senderFrame.url);
    if(event.senderFrame!==event.sender.mainFrame || url.origin!=='http://127.0.0.1:'+url.port)return;
    const models=require(path.join(process.resourcesPath,'cv-runtime/custom-models.js'));
    const config=models.panelConfig(models.readConfig());
    if(config.enabled)for(const p of config.providers)if(p.enabled!==false)
      for(const m of p.models)if(m.enabled!==false)labels.push([m.label||m.id,m.upstreamId||m.id]);
  } catch { /* Native menus remain usable without custom labels. */ }
  finally { event.returnValue=labels; }
});
