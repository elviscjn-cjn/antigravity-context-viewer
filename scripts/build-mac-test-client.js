'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync: run } = require('node:child_process');
const { builtinAsar: asar, collectUnpackedPaths } = require('../lib/asar-engine');
const source = '/Applications/Antigravity.app';
const home = path.join(os.homedir(), 'Applications');
const dest = path.join(home, 'Antigravity CV Test.app');
function hash(file) {
  const bytes = fs.readFileSync(file);
  return require('node:crypto').createHash('sha256')
    .update(bytes.subarray(16, 16 + bytes.readUInt32LE(12))).digest('hex');
}
function patch(js) {
  const start = 'async function startLanguageServer(port, csrf, options = {}) {';
  const flag = "            '--enable_sidecars',";
  if ([start, flag].some(x => js.split(x).length !== 2) || js.includes('--inference_api_server_url'))
    throw Error('Unexpected host source');
  const end = flag + "\n        ];";
  if (!js.includes(end)) throw Error('Unexpected host argument list');
  return js.replace(start, start + "\n    const cvEndpoint = await require('./cv/test-inference-host').endpoint();")
    .replace(end, flag + "\n            '--inference_api_server_url', cvEndpoint,\n        ];\n" +
      "        for (const key of ['--cloud_code_endpoint', '--api_server_url']) {\n" +
      "            const idx = args.indexOf(key);\n" +
      "            if (idx >= 0) args[idx + 1] = cvEndpoint;\n" +
      "        }");

}
async function build() {
  if (process.platform !== 'darwin' || fs.existsSync(dest)) throw Error('Requires macOS and an unused destination');
  run('codesign', ['--verify', '--strict', source]);
  const work = fs.mkdtempSync(path.join(home, '.cv-build-'));
  try {
    const copy = path.join(work, 'Test.app');
    run('ditto', [source, copy]);
    const plist = path.join(copy, 'Contents/Info.plist');
    const file = path.join(copy, 'Contents/Resources/app.asar');
    const key = 'ElectronAsarIntegrity.Resources/app\\.asar.hash';
    const get = k => run('plutil', ['-extract', k, 'raw', plist]).toString().trim();
    const set = (k,v) => run('plutil', ['-replace', k, '-string', v, plist]);
    if (!/^2\.4\d\.\d+$/.test(get('CFBundleShortVersionString')) || get(key) !== hash(file)) throw Error('Unexpected baseline');
    const dir = path.join(work, 'src');
    const unpackedPaths = collectUnpackedPaths(asar, file);
    asar.extractAll(file, dir);
    const host = path.join(dir, 'dist/languageServer.js');
    fs.writeFileSync(host, patch(fs.readFileSync(host, 'utf8')));
    const panel=fs.readFileSync(path.join(__dirname,'../sidecars/panel/sidecar-ui.html'),'utf8');
    const sprite=panel.match(/<svg [^>]*width="0"[\s\S]*?<\/svg>/)[0];
    const icons=require('../lib/model-icons').installModelIcons;
    const picker = require('../lib/role-picker').installRolePicker;
    fs.appendFileSync(path.join(dir, 'dist/preload.js'), `
if (process.isMainFrame && location.hostname === '127.0.0.1') {
  (${icons.toString()})(${JSON.stringify(sprite)}, () => electron_1.ipcRenderer.sendSync('cv:model-labels'));
  const ids = electron_1.ipcRenderer.sendSync('cv:role-ids');
  if (ids && (ids.orchestrators.length || ids.executors.length)) {
    electron_1.contextBridge.executeInMainWorld({func: ${picker.toString()}, args: [ids]});
  }
}
`);
    const cv = path.join(dir, 'dist/cv');
    fs.mkdirSync(cv);
    fs.writeFileSync(path.join(cv, 'node-path.json'), JSON.stringify(process.execPath));
    fs.copyFileSync(path.join(__dirname, '../lib/test-inference-host.js'), path.join(cv, 'test-inference-host.js'));
    const runtime = path.join(copy, 'Contents/Resources/cv-runtime');
    fs.mkdirSync(runtime);
    for (const name of ['test-inference-worker','cloudcode-proxy','custom-models','custom-generation','meter-proxy','local-api','asar-engine'])
      fs.copyFileSync(path.join(__dirname, '../lib', name+'.js'), path.join(runtime, name+'.js'));
    await asar.createPackageWithOptions(dir, file, { unpackedPaths });
    set(key, hash(file));
    set('CFBundleIdentifier', 'local.contextviewer.test');
    run('codesign', ['--force','--sign','-',copy]);
    run('codesign', ['--verify','--deep','--strict',copy]);
    fs.renameSync(copy, dest);
    console.log(dest);
  } finally { fs.rmSync(work, {recursive:true,force:true}); }
}
if (require.main === module) build().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { patch };
