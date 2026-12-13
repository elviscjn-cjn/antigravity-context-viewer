'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { manageProjectMemory } = require('../lib/meter-storage');
test('native project rule persists across conversations, stays scoped, pauses and preserves edits and deletions',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'agy-local-memory-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const a=path.join(root,'one'),b=path.join(root,'two');
  for(const dir of [a,b]) fs.mkdirSync(dir);
  const rule=dir=>path.join(dir,'.agents','rules','agy-project-memory.md');
  const capture=(dir,text,at=Date.now())=>manageProjectMemory(dir,{action:'capture',turns:[{at,text}]});
  const text='记住：本项目的验收颜色是杏黄。';
  assert.equal(manageProjectMemory(a,{action:'read'}).enabled,false);
  capture(a,text); assert.equal(fs.existsSync(path.join(a,'.agents')),false);
  assert.equal(manageProjectMemory(a,{action:'toggle',enabled:true}).enabled,true);
  capture(a,'以后用旧约定',1); capture(a,text); capture(b,text);
  const data=manageProjectMemory(a,{action:'read'});
  assert.equal(data.notes.length,1); assert.equal(fs.existsSync(rule(b)),false);
  assert.match(fs.readFileSync(rule(a),'utf8'),/^---\ntrigger: always_on/);
  assert.ok(fs.readFileSync(rule(a),'utf8').includes(text));
  const args={id:data.notes[0].id,previous:text};
  assert.equal(manageProjectMemory(a,{...args,action:'edit',text:'换成青蓝。'}).notes[0].text,'换成青蓝。');
  assert.equal(manageProjectMemory(a,{action:'toggle',enabled:false}).enabled,false);
  assert.equal(fs.existsSync(rule(a)),false); capture(a,'记住：关闭时的内容');
  assert.equal(manageProjectMemory(a,{action:'toggle',enabled:true}).notes.length,1);
  assert.equal(manageProjectMemory(a,{...args,action:'delete',previous:'换成青蓝。'}).notes.length,0);
  capture(a,text); assert.equal(manageProjectMemory(a,{action:'read'}).notes.length,0);
  fs.writeFileSync(rule(a),'user owned'); assert.equal(manageProjectMemory(a,{action:'toggle',enabled:false}).code,'conflict');
  assert.equal(fs.readFileSync(rule(a),'utf8'),'user owned');
});

test('dated agent Markdown is project-scoped, editable, and independent of user instructions',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'agy-agent-notes-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const other=path.join(root,'other');
  fs.mkdirSync(other);
  const call=(action,args={})=>manageProjectMemory(root,{action,...args});
  const rules=path.join(root,'.agents','rules');fs.mkdirSync(rules,{recursive:true});
  const instructions=path.join(rules,'agy-project-instructions.md');fs.writeFileSync(instructions,'Translate headings.');
  call('toggle',{enabled:true});
  const dir=path.join(root,'.agents','project-memory');
  const file=path.join(dir,'2026-12-03-layout.md');
  const original='# Label layout\n\n## Why\nReadable from a distance.\n\n## How to apply\n- Use two lines.\n';
  fs.writeFileSync(file,original);
  fs.writeFileSync(path.join(dir,'2026-12-04-units.md'),'# Units\nUse Celsius.');
  const note=call('read').notes.find(n=>n.day==='2026-12-03');
  assert.equal(note.title,'Label layout');assert.equal(note.path,file);assert.equal(note.source,'agent');
  assert.equal(manageProjectMemory(other,{action:'toggle',enabled:true}).notes.length,0);
  assert.equal(call('edit',{id:'agent-file/../rules/agy-project-instructions.md',previous:'',text:'Replace'}).code,'conflict');
  assert.equal(call('edit',{id:note.id,previous:'stale',text:'Replace'}).code,'conflict');
  const edited=original.replace('two','three');
  assert.equal(call('edit',{id:note.id,previous:original,text:edited}).ok,true);
  assert.equal(fs.readFileSync(file,'utf8'),edited);
  call('toggle',{enabled:false});
  assert.equal(call('read').notes.length,0);assert.equal(fs.readFileSync(file,'utf8'),edited);
  assert.equal(fs.readFileSync(instructions,'utf8'),'Translate headings.');
  assert.equal(call('toggle',{enabled:true}).notes.length,2);
  assert.equal(call('delete',{id:note.id,previous:edited}).notes.length,1);
  assert.equal(fs.existsSync(file),false);assert.equal(fs.readFileSync(instructions,'utf8'),'Translate headings.');
});

test('collector attributes local user preferences to the conversation workspace and excludes remote chats',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'agy-memory-scan-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for (const [key,dir] of Object.entries({AG_DIR:'host',AG_CLI_DIR:'cli',AG_METER_STATE_DIR:'meter'})) {
    const before=process.env[key];
    process.env[key]=path.join(root,dir);
    t.after(()=>{ if(before===undefined) delete process.env[key]; else process.env[key]=before; });
  }
  const readInChat = async (text,remote=false,action='read') => {
    const conversation=require('node:crypto').randomUUID();
    const meta={workspaceUris:[require('node:url').pathToFileURL(root).href],isRemote:remote};
    const steps=[{status:'DONE',metadata:{createdAt:new Date().toISOString()},userInput:{userResponse:text}}];
    const sessionFetch=async url=>{
      const method=String(url).split('/').pop();
      const data=method==='GetCascadeTrajectory'
        ? {status:'CASCADE_RUN_STATUS_IDLE',numTotalSteps:steps.length,numTotalGeneratorMetadata:0,trajectory:{steps,metadata:meta}}
        : method==='GetAllCascadeTrajectories' ? {trajectorySummaries:{[conversation]:{status:'CASCADE_RUN_STATUS_IDLE',stepCount:1}}} : {};
      return {ok:true,status:200,text:async()=>JSON.stringify(data),json:async()=>data};
    };
    return require('../lib/meter-collector').projectMemoryRequest('https://127.0.0.1:49999',
      {action,conversation},{csrfToken:'fixture',projectMemoryLocal:true,sessionFetch});
  };
  manageProjectMemory(root,{action:'toggle',enabled:true});
  const first=await readInChat('记住：交付时使用杏黄色。');
  assert.equal(first.notes.length,1);
  assert.deepEqual((await readInChat('核对项目约定')).notes,first.notes);
  const longPrompt="我们正在排一个虚构的灯塔展签项目。下面混有长期约定和一次性的演示条件，请现在整理项目记忆，只保留长期约定。不要修改项目代码或额外创建文件。\n\n请记住以下三条长期项目约定：\n1. 版式编号使用「松针-427」。\n2. 温度显示保留一位小数，单位写 °C。\n3. 发布摘要按「变化、证据、后续」排序。\n\n仅限本轮的演示条件：\n- 背景临时用橘色，演示结束即作废。\n- 示例观众人数取 19。不要记住这个数字。\n\n请简单确认。";
  const expected=['版式编号使用「松针-427」。','温度显示保留一位小数，单位写 °C。','发布摘要按「变化、证据、后续」排序。'];
  const consolidated=await readInChat(longPrompt,false,'consolidate');
  assert.deepEqual(consolidated.notes.slice(1).map(n=>n.text),expected);
  assert.deepEqual((await readInChat(longPrompt,false,'consolidate')).notes,consolidated.notes);
  assert.deepEqual((await readInChat('回顾之前的约定')).notes,consolidated.notes);
  assert.equal((await readInChat('记住：远程会话的内容。',true)).code,'no-project');
  assert.equal(manageProjectMemory(root,{action:'read'}).notes.length,4);
  manageProjectMemory(root,{action:'toggle',enabled:false});
  assert.equal((await readInChat('记住：关闭时的内容。')).enabled,false);
  assert.equal((await readInChat(longPrompt,false,'consolidate')).enabled,false);
  assert.equal(manageProjectMemory(root,{action:'toggle',enabled:true}).notes.length,4);
});

test('blank drafts resolve by native project, folderless prompts stay local, and ambiguous drafts fail closed', async t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'agy-memory-drafts-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const prior=process.env.AG_DIR;
  process.env.AG_DIR=root;
  t.after(()=>{if(prior===undefined)delete process.env.AG_DIR;else process.env.AG_DIR=prior;});
  const folder=path.join(root,'A');
  fs.mkdirSync(folder);
  const uri=require('node:url').pathToFileURL(folder).href;
  const id=require('node:crypto').randomUUID();
  let names=['a'], meta={projectId:'outside-of-project'}, cloud=false;
  const options={csrfToken:'fixture',projectMemoryLocal:true,sessionFetch:async(url,init)=>{
    let data={};
    const method=url.split('/').at(-1);
    if(method==='ListProjects')data={projectIds:names};
    if(method==='ReadProject')data={project:{id:JSON.parse(init.body).id,name:'A',projectResources:{resources:[{folderUri:uri}]}}};
    if(method==='GetCascadeTrajectory')data={cloud,trajectory:{cascadeId:id,metadata:meta}};
    return {ok:true,status:200,text:async()=>JSON.stringify(data)};
  }};
  const call=req=>require('../lib/meter-collector').projectMemoryRequest('https://127.0.0.1:49189',req,options);
  const project={kind:'project',name:'A',remote:false}, draft={kind:'standalone',remote:false};
  const named=await call({action:'toggle',enabled:true,draft:project});
  assert.equal(named.workspacePath,fs.realpathSync(folder));
  assert.equal((await call({action:'read',draft})).enabled,false);
  const enabled=await call({action:'toggle',enabled:true,draft});
  assert.ok(enabled.enabled);
  manageProjectMemory(enabled.workspacePath,{action:'capture',turns:[{at:Date.now()+1,text:'记住：无项目校验词是纸鸢。只回复收到。'}]});
  const prompt=()=>call({action:'standalone-prompt',conversation:id});
  assert.deepEqual((await prompt()).notes,['记住：无项目校验词是纸鸢。']);
  assert.deepEqual((await call({action:'read',draft:project})).notes,[]);
  for(const other of [{projectId:'unresolved'},{},{projectId:'outside-of-project',workspaceUris:[uri]}]){
    meta=other; assert.equal((await prompt()).notes,undefined);
  }
  meta={projectId:'outside-of-project'}; cloud=true;
  assert.equal((await prompt()).notes,undefined);
  assert.equal((await call({action:'read',draft:{...project,remote:true}})).ok,false);
  names=['a','b'];assert.equal((await call({action:'read',draft:project})).ok,false);
  assert.equal((await call({action:'toggle',enabled:false,draft})).enabled,false);
  cloud=false;assert.equal((await prompt()).notes,undefined);
});

test('consolidation reconciles only an exact bullet echo from the user chat',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'agy-memory-echo-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  manageProjectMemory(root,{action:'toggle',enabled:true});
  const file=path.join(root,'.agents','rules','agy-project-memory.md');
  fs.appendFileSync(file,'\n## 项目约定\n- 版式编号使用松针。\n');
  const req={action:'capture',turns:[{at:Date.now()+1,text:'请记住以下长期约定：\n- 版式编号使用松针。'}]};
  assert.deepEqual(manageProjectMemory(root,req).notes.map(n=>n.text),['版式编号使用松针。']);
  fs.appendFileSync(file,'\n- 同事手工编辑的其他内容。\n');
  assert.equal(manageProjectMemory(root,req).code,'conflict');
  assert.ok(fs.readFileSync(file,'utf8').includes('同事手工编辑的其他内容'));
});


test('Chromium manages dated project notes from General and conversation details, shows Git notice, closes on project switch, and cleans up on dispose', t => {
  const browser = [
    process.env.AG_CM_TEST_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].find(p => p && fs.existsSync(p));
  if (!browser) return t.skip('Chromium unavailable');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-workspace-controls-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true, maxRetries: 3 }));
  const file = path.join(tmp, 'ui.html');
  const html = '<section id="env"></section><div data-testid="settings-sidebar"><button data-testid="settings-nav-item-General">General</button></div><section id="agent-permissions"></section>';
  const driver = async function () {
    window.addEventListener('error', e => { window.driverError = e.message; });
    const q = s => document.querySelector(s), assert = (v, k) => { if (!v) throw Error(k); };
    let enabled = false, currentSid = 'sid-a';
    const datedNotes = [
      { id: 'old', source: 'agent', day: '2026-12-03', at: 10, title: 'First learning', text: '# First learning', path: 'test/folder/.agents/project-memory/2026-12-03-first.md' },
      { id: 'new', source: 'agent', day: '2026-12-05', at: 20, title: 'Second learning', text: '# Second learning\n\n- **Why**: Shape survives printing.', path: 'test/folder/.agents/project-memory/2026-12-05-second.md' }
    ];
    const tick = (ms = 25) => new Promise(r => setTimeout(r, ms));
    const controller = createProjectMemory({
      language: () => 'zh-CN',
      dateLocale: () => 'zh-CN',
      t: k => PROJECT_MEMORY_FALLBACK_COPY[k] || k,
      isPluginMode: () => true,
      conversation: () => currentSid,
      openSettings() { },
      request: async r => {
        if (r.action === 'toggle') enabled = r.enabled;
        if (r.action === 'edit') {
          const note = datedNotes.find(n => n.id === r.id);
          assert(note?.text === r.previous, 'edit preserves previous note');
          note.text = r.text;
        }
        if (r.action === 'delete') datedNotes.splice(datedNotes.findIndex(n => n.id === r.id), 1);
        return { ok: true, enabled, project: currentSid === 'sid-b' ? 'Project B' : 'Project A', workspacePath: currentSid === 'sid-b' ? '/tmp/b' : '/tmp/a', notes: enabled ? datedNotes : [] };
      }
    });
    document.dispatchEvent(new CustomEvent('ag-conversation-environment', { detail: { container: q('#env'), conversation: 'sid-a', close() { } } }));
    await tick();
    const toggle = q('#env input');
    toggle.click(); await tick(); assert(enabled && toggle.checked, 'one-click enable');
    toggle.click(); await tick(); assert(!enabled, 'one-click pause');
    q('#env button').click(); await tick();
    assert(q('dialog').textContent.includes('Memory is off'), 'off state');
    assert(q('dialog').textContent.includes('.gitignore'), 'git privacy notice visible');
    assert(q('dialog').textContent.includes('Plugin edition'), 'edition difference note visible');
    q('.ag-ws-notes button').click(); await tick(30);
    assert(q('dialog').textContent.includes('Automatic memory is on'), 'on state');
    const detailButton = label => [...document.querySelectorAll('.ag-ws-detail button')].find(b => b.textContent === label);
    assert([...document.querySelectorAll('.ag-ws-note-day')].map(e => e.textContent).join(',') === '2026年12月5日,2026年12月3日', 'date groups newest first in locale');
    assert(q('.ag-ws-note-path').textContent.endsWith('2026-12-05-second.md') && q('.ag-ws-note-body strong').textContent === 'Why', 'agent Markdown detail');
    detailButton('Edit').click();
    q('.ag-ws-detail textarea').value = '# Second learning\nUpdated fact'; detailButton('Save').click(); await tick();
    assert(q('.ag-ws-note-body').textContent.includes('Updated fact'), 'edited Markdown shown');
    document.querySelectorAll('.ag-ws-note')[1].click(); detailButton('Delete').click(); detailButton('Confirm deletion').click(); await tick();
    assert(document.querySelectorAll('.ag-ws-note-day').length === 1 && q('.ag-ws-note').textContent === 'Second learning', 'delete refreshes selection and date groups');

    // Switching project closes stale modal immediately.
    currentSid = 'sid-b';
    controller.sync();
    await tick(30);
    assert(!q('dialog'), 'stale project memory modal closed after switching project');

    // Re-open on Project B via General settings.
    const generalManage = [...q('#ag-ws-memory-setting').querySelectorAll('button')].find(b => b.textContent === 'Manage memory');
    assert(q('#ag-ws-memory-setting').textContent.includes('.gitignore'), 'setting shows git privacy notice');
    generalManage.click(); await tick();
    assert(q('dialog')?.textContent.includes('Project B'), 'modal reflects switched project B');
    controller.dispose();
    assert(!q('#ag-ws-project-memory-style') && !q('dialog') && !q('#ag-ws-memory-setting'), 'dispose cleans up style, modal, and setting');
  };
  const ui = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/project-memory.js'), 'utf8');
  fs.writeFileSync(file, html + '<script>' + ui + '\n;(' + driver.toString() + ')().then(()=>document.body.textContent="WORKSPACE_TEST_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>');
  const run = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + path.join(tmp, 'profile'), '--virtual-time-budget=4000', '--dump-dom', require('node:url').pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000, maxBuffer: 2e6 });
  assert.match(run.stdout || '', /<body>WORKSPACE_TEST_PASSED<\/body>/, String(run.stdout || run.stderr).slice(-800));
});

test('security hardening: disabled projects never create .agents or touch .gitignore; rejects hardlinks, symlinks, oversize files, and mismatched project scope', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-memory-sec-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projA = path.join(root, 'proj-a');
  const projB = path.join(root, 'proj-b');
  const outside = path.join(root, 'outside.md');
  fs.mkdirSync(projA);
  fs.mkdirSync(projB);
  fs.writeFileSync(outside, '# Secret outside\nDo not touch\n');
  const gitignorePath = path.join(projA, '.gitignore');
  fs.writeFileSync(gitignorePath, 'node_modules/\n');

  // 1. Disabled project must never create .agents on read/capture/toggle(false)/edit/delete.
  assert.equal(manageProjectMemory(projA, { action: 'read' }).enabled, false);
  assert.equal(manageProjectMemory(projA, { action: 'capture', turns: [{ at: Date.now(), text: '记住：不应创建目录' }] }).ok, true);
  assert.equal(manageProjectMemory(projA, { action: 'toggle', enabled: false }).enabled, false);
  assert.equal(manageProjectMemory(projA, { action: 'edit', id: 'x', previous: '', text: 'y' }).code, 'invalid');
  assert.equal(fs.existsSync(path.join(projA, '.agents')), false, 'disabled project must not create .agents');

  // 2. Enable project A; .gitignore must stay completely untouched.
  assert.equal(manageProjectMemory(projA, { action: 'toggle', enabled: true }).enabled, true);
  assert.equal(fs.readFileSync(gitignorePath, 'utf8'), 'node_modules/\n', '.gitignore must never be modified');

  // 3. Hardlink & oversize file inside .agents/project-memory are ignored and rejected on edit/delete.
  const memDir = path.join(projA, '.agents', 'project-memory');
  const hardlinkFile = path.join(memDir, '2026-12-08-hardlink.md');
  fs.linkSync(outside, hardlinkFile);
  const oversizeFile = path.join(memDir, '2026-12-08-oversize.md');
  fs.writeFileSync(oversizeFile, '# Huge\n' + 'x'.repeat(40 * 1024));
  const readRes = manageProjectMemory(projA, { action: 'read' });
  assert.equal(readRes.notes.length, 0, 'hardlinks and oversize files must not be exposed');
  assert.equal(manageProjectMemory(projA, { action: 'delete', id: 'agent-file/2026-12-08-hardlink.md', previous: '# Secret outside\nDo not touch\n' }).code, 'conflict');
  assert.equal(manageProjectMemory(projA, { action: 'edit', id: 'agent-file/..\\outside.md', previous: '', text: 'pwn' }).code, 'conflict');
  assert.equal(fs.readFileSync(outside, 'utf8'), '# Secret outside\nDo not touch\n');

  // 4. Hardlink replacing active rule file must fail with conflict.
  const activeRule = path.join(projA, '.agents', 'rules', 'agy-project-memory.md');
  const ruleCopy = path.join(root, 'rule-hardlink-copy.md');
  fs.linkSync(activeRule, ruleCopy);
  assert.equal(manageProjectMemory(projA, { action: 'read' }).code, 'conflict');
  fs.unlinkSync(ruleCopy);
  assert.equal(manageProjectMemory(projA, { action: 'read' }).ok, true);

  // 5. Symlink directory or symlink rule fails closed with conflict (skip only if OS denies symlink creation).
  const symDir = path.join(projB, '.agents');
  let symlinkCreated = false;
  try {
    fs.symlinkSync(path.join(projA, '.agents'), symDir, 'junction');
    symlinkCreated = true;
  } catch { }
  if (symlinkCreated) {
    assert.equal(manageProjectMemory(projB, { action: 'read' }).code, 'conflict');
  }

  // 6. Mismatched expectedWorkspacePath or wrong conversation ID is rejected.
  const convId = require('node:crypto').randomUUID();
  const wrongId = require('node:crypto').randomUUID();
  const uriA = require('node:url').pathToFileURL(projA).href;
  const sessionFetch = async url => {
    const method = String(url).split('/').pop();
    const data = method === 'GetCascadeTrajectory'
      ? { trajectory: { cascadeId: convId, steps: [], metadata: { workspaceUris: [uriA] } } }
      : { trajectorySummaries: { [convId]: { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 0 } } };
    return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
  };
  const collector = require('../lib/meter-collector');
  const scopeMismatch = await collector.projectMemoryRequest('https://127.0.0.1:49111', {
    action: 'toggle', enabled: false, conversation: convId, expectedWorkspacePath: projB
  }, { csrfToken: 't', projectMemoryLocal: true, sessionFetch });
  assert.equal(scopeMismatch.code, 'scope-changed');
  assert.equal(manageProjectMemory(projA, { action: 'read' }).enabled, true, 'projA must not be toggled when scope changed');

  // Wrong conversation ID whose returned trajectory belongs to another cascadeId is rejected.
  const wrongConvRes = await collector.projectMemoryRequest('https://127.0.0.1:49111', {
    action: 'read', conversation: wrongId
  }, {
    csrfToken: 't',
    projectMemoryLocal: true,
    sessionFetch: async url => {
      const method = String(url).split('/').pop();
      const data = method === 'GetCascadeTrajectory'
        ? { trajectory: { cascadeId: convId, steps: [], metadata: { workspaceUris: [uriA] } } }
        : {};
      return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
    }
  });
  assert.equal(wrongConvRes.ok, false);
});

test('plugin live-host /project-memory works with local CDP bridge, blocks remote SSH bridge, and reports standalone unsupported', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-plugin-memory-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projDir = path.join(root, 'local-proj');
  fs.mkdirSync(projDir);
  const uri = require('node:url').pathToFileURL(projDir).href;
  const convId = require('node:crypto').randomUUID();
  const origin = 'http://127.0.0.1:41998';
  let remoteFlag = false;

  const liveHost = require('../lib/live-host');
  const handler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: 'test-token-222',
    getAllowedOrigins: () => [origin],
    hasCdpBridgeForOrigin: () => true, // Simulate plugin edition using CDP bridge for local window
    isRemoteCdpOrigin: () => remoteFlag,
    getCdpSessionFetch: () => async url => {
      const method = String(url).split('/').pop();
      const data = method === 'GetCascadeTrajectory'
        ? { trajectory: { cascadeId: convId, steps: [], metadata: { workspaceUris: [uri] } } }
        : method === 'GetAllCascadeTrajectories'
          ? { trajectorySummaries: { [convId]: { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 0 } } }
          : {};
      return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
    },
    getCdpCsrfTokenResolver: () => async () => 'csrf-fixture'
  });
  const server = require('node:http').createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); });
  const port = server.address().port;

  const post = payload => new Promise((resolve, reject) => {
    const req = require('node:http').request({
      host: '127.0.0.1',
      port,
      path: '/project-memory',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': origin,
        'X-AG-Context-Token': 'test-token-222'
      }
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve(JSON.parse(body)));
    });
    req.on('error', reject);
    req.end(JSON.stringify(payload));
  });

  // 1. Local CDP bridge succeeds (previously failed because !hasCdpBridgeForOrigin was false).
  const localRead = await post({ action: 'read', conversation: convId });
  assert.equal(localRead.ok, true);
  assert.equal(localRead.enabled, false);
  assert.equal(localRead.project, 'local-proj');

  // 2. Plugin edition does not falsely enable standalone (No Project) memory.
  const standaloneRes = await post({ action: 'read', draft: { kind: 'standalone', remote: false } });
  assert.equal(standaloneRes.ok, false);
  assert.equal(standaloneRes.code, 'standalone-unsupported');

  // 3. Remote SSH CDP origin is blocked from touching local files.
  remoteFlag = true;
  const remoteRes = await post({ action: 'toggle', enabled: true, conversation: convId });
  assert.equal(remoteRes.ok, false);
  assert.equal(remoteRes.code, 'no-project');
  assert.equal(fs.existsSync(path.join(projDir, '.agents')), false);
});

test('standard edition sendUserCascadeMessage bypasses memory when off and caps wait at 300ms without dropping or duplicating sends', async () => {
  const vm = require('node:vm');
  const src = require('../lib/modular-installer').generateMainWorldDecoratorScript();
  const sent = [];
  let memoryCalls = 0;
  let memoryResponder = async () => ({ ok: true, notes: [] });

  const sandbox = {
    setTimeout,
    clearTimeout,
    Promise,
    WeakSet,
    Proxy,
    Object,
    Array,
    Reflect,
    console,
    __AG_METER_STANDALONE_MEMORY_ENABLED__: false,
    contextMeterAPI: {
      projectMemory: payload => {
        memoryCalls += 1;
        return memoryResponder(payload);
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);

  const client = {
    sendUserCascadeMessage(req) {
      sent.push(req);
      return Promise.resolve({ ok: true });
    }
  };
  // Verify direct send-bypass & 300ms cap in wrapped function source and runtime behavior.
  assert.ok(src.includes('__AG_METER_STANDALONE_MEMORY_ENABLED__!==true'), 'must synchronously bypass when standalone memory is off');
  assert.ok(src.includes(',300)'), 'must cap wait at 300ms');
  assert.ok(!src.includes(',2000)'), 'must not retain 2000ms send delay');
  assert.equal(typeof sandbox.__JETSKI_LS_CLIENT_DECORATOR__, 'function', 'decorator should register on globalThis');

  const req1 = { cascadeId: '11111111-1111-1111-1111-111111111111', items: [{ text: 'hello' }] };
  const proxied = sandbox.__JETSKI_LS_CLIENT_DECORATOR__(client);

  // 1. Disabled: zero projectMemory calls, synchronous passthrough, untouched req.
  await proxied.sendUserCascadeMessage(req1);
  assert.equal(memoryCalls, 0);
  assert.equal(sent.length, 1);
  assert.strictEqual(sent[0], req1);

  // 2. Enabled + slow backend (>1000ms): times out within ~300ms, sends original req exactly once.
  sandbox.__AG_METER_STANDALONE_MEMORY_ENABLED__ = true;
  let slowTimer = null;
  memoryResponder = () => new Promise(resolve => {
    slowTimer = setTimeout(() => resolve({ ok: true, notes: ['late note'] }), 1200);
  });
  const t0 = Date.now();
  await proxied.sendUserCascadeMessage(req1);
  const elapsed = Date.now() - t0;
  if (slowTimer) clearTimeout(slowTimer);
  assert.ok(elapsed < 800, `expected <=300ms timeout cap, got ${elapsed}ms`);
  assert.equal(sent.length, 2, 'must send exactly once on timeout');
  assert.strictEqual(sent[1], req1, 'timed out send must pass original req unmodified');

  // 3. Enabled + backend throws: sends original req exactly once.
  memoryResponder = () => Promise.reject(new Error('backend down'));
  await proxied.sendUserCascadeMessage(req1);
  assert.equal(sent.length, 3, 'must send exactly once on error');
  assert.strictEqual(sent[2], req1);
});

test('project memory i18n covers all 20 locales without inline three-language branches', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/project-memory.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/i18n.js'), 'utf8');
  const keys = [...i18nSrc.matchAll(/'(projMem\.[^']+)'\s*:/g)].map(m => m[1]);
  assert.ok(keys.length >= 25, `expected projMem keys, got ${keys.length}`);
  assert.ok(!/function\s+word\s*\(/.test(ui) && !/const\s+word\s*=/.test(ui), 'project-memory.js must use deps.t instead of inline word()');
  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  for (const file of fs.readdirSync(localesDir).filter(f => f.endsWith('.json'))) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', `${file} missing ${key}`);
      assert.ok(data[key].trim().length > 0, `${file} empty ${key}`);
    }
  }
});

test('plugin live-host /scan captures local project memory over CDP bridge, skips remote SSH, and never touches disabled projects', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-plugin-scan-memory-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [key, dir] of Object.entries({ AG_DIR: 'host', AG_CLI_DIR: 'cli', AG_METER_STATE_DIR: 'meter' })) {
    const before = process.env[key];
    process.env[key] = path.join(root, dir);
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const enabledProj = path.join(root, 'enabled-proj');
  const disabledProj = path.join(root, 'disabled-proj');
  fs.mkdirSync(enabledProj, { recursive: true });
  fs.mkdirSync(disabledProj, { recursive: true });
  manageProjectMemory(enabledProj, { action: 'toggle', enabled: true });

  const convLocal = require('node:crypto').randomUUID();
  const convRemote = require('node:crypto').randomUUID();
  const convDisabled = require('node:crypto').randomUUID();
  const origin = 'http://127.0.0.1:41997';
  let remoteFlag = false;

  const trajectoryByConv = {
    [convLocal]: {
      meta: { workspaceUris: [require('node:url').pathToFileURL(enabledProj).href], isRemote: false },
      text: '记住：插件版自动收集测试使用琥珀色。'
    },
    [convRemote]: {
      meta: { workspaceUris: [require('node:url').pathToFileURL(enabledProj).href], isRemote: false },
      text: '记住：远程 SSH 窗口的偏好不得被写入本机。'
    },
    [convDisabled]: {
      meta: { workspaceUris: [require('node:url').pathToFileURL(disabledProj).href], isRemote: false },
      text: '记住：未开启记忆的项目不得创建任何文件。'
    }
  };

  const liveHost = require('../lib/live-host');
  const handler = liveHost.createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret: 'test-token-sec5',
    getAllowedOrigins: () => [origin],
    hasCdpBridgeForOrigin: () => true,
    isRemoteCdpOrigin: () => remoteFlag,
    getCdpSessionFetch: () => async (url, init) => {
      const method = String(url).split('/').pop();
      let reqBody = {};
      try { reqBody = JSON.parse(String(init?.body || '{}')); } catch { }
      if (method === 'GetCascadeTrajectory') {
        const cid = reqBody.cascadeId || convLocal;
        const spec = trajectoryByConv[cid] || trajectoryByConv[convLocal];
        const steps = [{ status: 'DONE', metadata: { createdAt: new Date().toISOString() }, userInput: { userResponse: spec.text } }];
        const data = { status: 'CASCADE_RUN_STATUS_IDLE', numTotalSteps: 1, numTotalGeneratorMetadata: 0, trajectory: { cascadeId: cid, steps, metadata: spec.meta } };
        return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
      }
      if (method === 'GetAllCascadeTrajectories') {
        const summaries = {};
        for (const cid of Object.keys(trajectoryByConv)) {
          summaries[cid] = { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 1 };
        }
        const data = { trajectorySummaries: summaries };
        return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data };
      }
      return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) };
    },
    getCdpCsrfTokenResolver: () => async () => 'csrf-fixture'
  });
  const server = require('node:http').createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); });
  const port = server.address().port;

  const postScan = payload => new Promise((resolve, reject) => {
    const req = require('node:http').request({
      host: '127.0.0.1',
      port,
      path: '/scan',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': origin,
        'X-AG-Context-Token': 'test-token-sec5'
      }
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve(JSON.parse(body)));
    });
    req.on('error', reject);
    req.end(JSON.stringify(payload));
  });

  // 1. 本地窗口经由 CDP 调试桥 /scan，应自动收集已开启记忆项目的偏好笔记
  remoteFlag = false;
  const resLocal = await postScan({ id: convLocal, force: true });
  assert.equal(resLocal.ok, true);
  const notesAfterLocal = manageProjectMemory(enabledProj, { action: 'read' }).notes;
  assert.ok(notesAfterLocal.some(n => String(n.text || '').includes('琥珀色')), 'local CDP bridge /scan should auto-capture project memory note');

  // 2. 远程 SSH 窗口经由 /scan，不得收集也不得写入本机项目
  remoteFlag = true;
  const resRemote = await postScan({ id: convRemote, force: true });
  assert.equal(resRemote.ok, true);
  const notesAfterRemote = manageProjectMemory(enabledProj, { action: 'read' }).notes;
  assert.equal(notesAfterRemote.some(n => String(n.text || '').includes('远程 SSH')), false, 'remote SSH /scan must not capture local project memory');

  // 3. 未开启项目记忆的本地项目，/scan 不得创建 .agents 目录或任何文件
  remoteFlag = false;
  const resDisabled = await postScan({ id: convDisabled, force: true });
  assert.equal(resDisabled.ok, true);
  assert.equal(fs.existsSync(path.join(disabledProj, '.agents')), false, 'disabled project must not have .agents created by /scan');
});

/**
 * 构造与 Antigravity 2.39.0 `@bufbuild/protobuf` v2 同构的规范化(create)与 JSON 序列化校验器
 */
function createProtoV2SendSerializer() {
  const SCHEMAS = {
    'exa.language_server_pb.SendUserCascadeMessageRequest': {
      typeName: 'exa.language_server_pb.SendUserCascadeMessageRequest',
      fields: [
        { name: 'cascade_id', localName: 'cascadeId', kind: 'scalar', scalar: 'string', implicit: true },
        { name: 'items', localName: 'items', kind: 'list', itemSchema: 'exa.codeium_common_pb.TextOrScopeItem' },
        { name: 'cascade_config', localName: 'cascadeConfig', kind: 'message', message: 'exa.cortex_pb.CascadeConfig' }
      ]
    },
    'exa.codeium_common_pb.TextOrScopeItem': {
      typeName: 'exa.codeium_common_pb.TextOrScopeItem',
      fields: [
        { name: 'text', localName: 'text', kind: 'scalar', scalar: 'string', implicit: true }
      ]
    },
    'exa.cortex_pb.CascadeConfig': {
      typeName: 'exa.cortex_pb.CascadeConfig',
      fields: [
        { name: 'planner_config', localName: 'plannerConfig', kind: 'message', message: 'exa.cortex_pb.CascadePlannerConfig' },
        { name: 'checkpoint_config', localName: 'checkpointConfig', kind: 'message', message: 'exa.cortex_pb.CheckpointConfig' },
        { name: 'dynamic_workspace_uris', localName: 'dynamicWorkspaceUris', kind: 'list', itemKind: 'scalar' }
      ]
    },
    'exa.cortex_pb.CascadePlannerConfig': {
      typeName: 'exa.cortex_pb.CascadePlannerConfig',
      fields: [
        { name: 'plan_model', localName: 'planModel', kind: 'scalar', scalar: 'enum', implicit: true },
        { name: 'tool_config', localName: 'toolConfig', kind: 'message', message: 'exa.cortex_pb.CascadeToolConfig' },
        { name: 'prompt_section_customization_config', localName: 'promptSectionCustomizationConfig', kind: 'message', message: 'exa.cortex_pb.PromptSectionCustomizationConfig' }
      ]
    },
    'exa.cortex_pb.CascadeToolConfig': {
      typeName: 'exa.cortex_pb.CascadeToolConfig',
      fields: [
        { name: 'auto_interaction_behavior', localName: 'autoInteractionBehavior', kind: 'scalar', scalar: 'enum', implicit: true }
      ]
    },
    'exa.cortex_pb.CheckpointConfig': {
      typeName: 'exa.cortex_pb.CheckpointConfig',
      fields: [
        { name: 'max_token_limit', localName: 'maxTokenLimit', kind: 'scalar', scalar: 'uint32', implicit: true }
      ]
    },
    'exa.cortex_pb.PromptSectionCustomizationConfig': {
      typeName: 'exa.cortex_pb.PromptSectionCustomizationConfig',
      fields: [
        { name: 'remove_prompt_sections', localName: 'removePromptSections', kind: 'list', itemKind: 'scalar' },
        { name: 'add_prompt_sections', localName: 'addPromptSections', kind: 'list', itemSchema: 'exa.cortex_pb.CustomPromptSection' },
        { name: 'append_prompt_sections', localName: 'appendPromptSections', kind: 'list', itemSchema: 'exa.cortex_pb.PromptSection' },
        { name: 'replace_prompt_sections', localName: 'replacePromptSections', kind: 'list', itemSchema: 'exa.cortex_pb.PromptSection' },
        { name: 'template_overrides', localName: 'templateOverrides', kind: 'map' }
      ]
    },
    'exa.cortex_pb.CustomPromptSection': {
      typeName: 'exa.cortex_pb.CustomPromptSection',
      fields: [
        { name: 'prompt_section', localName: 'promptSection', kind: 'message', message: 'exa.cortex_pb.PromptSection' },
        { name: 'insert_after_section', localName: 'insertAfterSection', kind: 'oneof', oneof: 'placement' },
        { name: 'insert_before_section', localName: 'insertBeforeSection', kind: 'oneof', oneof: 'placement' }
      ]
    },
    'exa.cortex_pb.PromptSection': {
      typeName: 'exa.cortex_pb.PromptSection',
      fields: [
        { name: 'title', localName: 'title', kind: 'scalar', scalar: 'string', implicit: true },
        { name: 'content', localName: 'content', kind: 'scalar', scalar: 'string', implicit: true },
        { name: 'criteria', localName: 'criteria', kind: 'list', itemKind: 'scalar' }
      ]
    }
  };

  function isMessage(val, schemaName) {
    return val !== null && typeof val === 'object' && typeof val.$typeName === 'string' && val.$typeName === schemaName;
  }

  function createMessage(schemaName, init) {
    if (isMessage(init, schemaName)) return init;
    const schema = SCHEMAS[schemaName];
    const msg = { $typeName: schema.typeName };
    for (const f of schema.fields) {
      if (f.kind === 'list') msg[f.localName] = [];
      else if (f.kind === 'map') msg[f.localName] = {};
      else if (f.kind === 'oneof') msg[f.oneof] = { case: undefined };
      else if (f.kind === 'scalar' && f.implicit) msg[f.localName] = f.scalar === 'string' ? '' : 0;
    }
    if (!init || typeof init !== 'object') return msg;
    for (const f of schema.fields) {
      if (f.kind === 'oneof') {
        const group = init[f.oneof];
        if (group && group.case === f.localName) {
          msg[f.oneof] = { case: f.localName, value: group.value };
        }
        continue;
      }
      const val = init[f.localName];
      if (val == null) continue;
      if (f.kind === 'message') {
        msg[f.localName] = isMessage(val, f.message) ? val : createMessage(f.message, val);
      } else if (f.kind === 'list') {
        msg[f.localName] = f.itemSchema
          ? val.map(item => (isMessage(item, f.itemSchema) ? item : createMessage(f.itemSchema, item)))
          : val.slice();
      } else if (f.kind === 'map') {
        msg[f.localName] = { ...val };
      } else {
        msg[f.localName] = val;
      }
    }
    return msg;
  }

  function assertFieldOwner(msg, schemaName, fieldName) {
    if (!msg || msg.$typeName !== schemaName) {
      const err = new Error(`cannot use field ${schemaName}.${fieldName} with message ${msg ? msg.$typeName : undefined}`);
      err.name = 'ForeignFieldError';
      throw err;
    }
  }

  function encodeMessage(schemaName, msg) {
    const schema = SCHEMAS[schemaName];
    const out = {};
    for (const f of schema.fields) {
      assertFieldOwner(msg, schemaName, f.name);
      if (f.kind === 'oneof') {
        const group = msg[f.oneof];
        if (group.case === f.localName) out[f.localName] = group.value;
        continue;
      }
      if (f.kind === 'list') {
        const arr = msg[f.localName];
        if (arr.length > 0) {
          out[f.localName] = f.itemSchema ? arr.map(item => encodeMessage(f.itemSchema, item)) : arr.slice();
        }
        continue;
      }
      if (f.kind === 'map') {
        const keys = Object.keys(msg[f.localName]);
        if (keys.length > 0) out[f.localName] = { ...msg[f.localName] };
        continue;
      }
      if (f.kind === 'message') {
        if (msg[f.localName] !== undefined) out[f.localName] = encodeMessage(f.message, msg[f.localName]);
        continue;
      }
      const v = msg[f.localName];
      if (f.scalar === 'string' ? v !== '' : v !== 0) out[f.localName] = v;
    }
    return out;
  }

  return {
    create: createMessage,
    normalizeAndEncode(req) {
      const normalized = createMessage('exa.language_server_pb.SendUserCascadeMessageRequest', req);
      return encodeMessage('exa.language_server_pb.SendUserCascadeMessageRequest', normalized);
    }
  };
}

test('standalone memory injection encodes cleanly for 2.39 protobuf v2 ($typeName) and preserves 2.38 plain-object compatibility', async () => {
  const vm = require('node:vm');
  const src = require('../lib/modular-installer').generateMainWorldDecoratorScript();
  const serializer = createProtoV2SendSerializer();
  const diagLogs = [];
  let memoryPayload = { ok: true, guide: 'Use standalone memory directory.', notes: ['Prefer concise answers.'] };

  const sandbox = {
    setTimeout,
    clearTimeout,
    Promise,
    WeakSet,
    Proxy,
    Object,
    Array,
    Reflect,
    console: { warn: () => {}, log: () => {}, error: () => {} },
    __AG_METER_STANDALONE_MEMORY_ENABLED__: true,
    contextMeterAPI: {
      projectMemory: async () => memoryPayload,
      probeDiag: async (entry) => { diagLogs.push(entry); return { ok: true }; }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);

  // 1. 2.39.0 形态：顶层及各子消息带 $typeName，经过 ConnectRPC create + toJson 编码不得抛出 ForeignFieldError
  const encodedPayloads = [];
  const clientV2 = {
    async sendUserCascadeMessage(req) {
      const json = serializer.normalizeAndEncode(req);
      encodedPayloads.push(json);
      return { ok: true };
    }
  };
  const wrappedV2 = sandbox.__JETSKI_LS_CLIENT_DECORATOR__(clientV2);
  const siblingTool = { $typeName: 'exa.cortex_pb.CascadeToolConfig', autoInteractionBehavior: 2 };
  const siblingItem = { $typeName: 'exa.codeium_common_pb.TextOrScopeItem', text: 'hello' };
  const reqV2 = {
    $typeName: 'exa.language_server_pb.SendUserCascadeMessageRequest',
    cascadeId: '22222222-2222-2222-2222-222222222222',
    items: [siblingItem],
    cascadeConfig: {
      $typeName: 'exa.cortex_pb.CascadeConfig',
      dynamicWorkspaceUris: [],
      plannerConfig: {
        $typeName: 'exa.cortex_pb.CascadePlannerConfig',
        planModel: 1525,
        toolConfig: siblingTool
      }
    }
  };
  await wrappedV2.sendUserCascadeMessage(reqV2);
  assert.equal(encodedPayloads.length, 1);
  const pscc = encodedPayloads[0].cascadeConfig?.plannerConfig?.promptSectionCustomizationConfig;
  assert.ok(pscc && Array.isArray(pscc.addPromptSections) && pscc.addPromptSections.length === 1);
  assert.equal(pscc.addPromptSections[0].promptSection.title, 'local_project_memory');
  assert.ok(pscc.addPromptSections[0].promptSection.content.includes('Prefer concise answers.'));
  assert.equal(pscc.addPromptSections[0].insertAfterSection, 'user_rules');
  assert.equal(encodedPayloads[0].cascadeConfig.plannerConfig.toolConfig.autoInteractionBehavior, 2);
  assert.equal(encodedPayloads[0].items[0].text, 'hello');

  // 1b. 无任何笔记时仅注入 guide，同样可被 2.39.0 编码
  memoryPayload = { ok: true, guide: 'Guide only when empty.', notes: [] };
  await wrappedV2.sendUserCascadeMessage(reqV2);
  assert.equal(encodedPayloads.length, 2);
  const psccEmpty = encodedPayloads[1].cascadeConfig.plannerConfig.promptSectionCustomizationConfig;
  assert.ok(psccEmpty.addPromptSections[0].promptSection.content.includes('Guide only when empty.'));
  assert.equal(psccEmpty.addPromptSections[0].insertAfterSection, 'user_rules');
  assert.equal(diagLogs.length, 0);

  // 2. 2.38.0 形态：顶层无 $typeName 的普通对象请求，保持原有平铺 insertAfterSection 与无 $typeName 结构
  const rawSentV1 = [];
  const clientV1 = {
    async sendUserCascadeMessage(req) {
      rawSentV1.push(req);
      return { ok: true };
    }
  };
  const wrappedV1 = sandbox.__JETSKI_LS_CLIENT_DECORATOR__(clientV1);
  memoryPayload = { ok: true, guide: 'Guide v1.', notes: ['Note v1.'] };
  const reqV1 = {
    cascadeId: '33333333-3333-3333-3333-333333333333',
    items: [{ text: 'hi' }],
    cascadeConfig: { plannerConfig: { planModel: 1037 } }
  };
  await wrappedV1.sendUserCascadeMessage(reqV1);
  assert.equal(rawSentV1.length, 1);
  assert.equal(rawSentV1[0].$typeName, undefined);
  const secV1 = rawSentV1[0].cascadeConfig.plannerConfig.promptSectionCustomizationConfig.addPromptSections[0];
  assert.equal(secV1.promptSection.title, 'local_project_memory');
  assert.equal(secV1.insertAfterSection, 'user_rules');
  assert.equal(secV1.placement, undefined);
});

test('standalone memory injection falls back to original request on encode failure with sanitized log and never retries server/abort errors', async () => {
  const vm = require('node:vm');
  const src = require('../lib/modular-installer').generateMainWorldDecoratorScript();
  const diagLogs = [];
  const warnLogs = [];
  const secretMemoryText = 'SECRET_PROJECT_MEMORY_TOKEN_987654';
  const secretGuideText = 'SECRET_GUIDE_BODY_123456';

  const sandbox = {
    setTimeout,
    clearTimeout,
    Promise,
    WeakSet,
    Proxy,
    Object,
    Array,
    Reflect,
    console: {
      warn: (...args) => warnLogs.push(args.map(String).join(' ')),
      log: () => {},
      error: () => {}
    },
    __AG_METER_STANDALONE_MEMORY_ENABLED__: true,
    contextMeterAPI: {
      projectMemory: async () => ({ ok: true, guide: secretGuideText, notes: [secretMemoryText] }),
      probeDiag: async (entry) => { diagLogs.push(entry); return { ok: true }; }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);

  // 1. 注入后编码阶段异步抛出 ForeignFieldError：自动放弃注入，用原 req 重试一次且日志不含记忆正文
  const received = [];
  const failingEncodeClient = {
    async sendUserCascadeMessage(req) {
      received.push(req);
      if (received.length === 1) {
        const err = new Error('cannot use field exa.cortex_pb.PromptSectionCustomizationConfig.remove_prompt_sections with message undefined');
        err.name = 'ForeignFieldError';
        throw err;
      }
      return { ok: true, fallbackSucceeded: true };
    }
  };
  const wrappedFail = sandbox.__JETSKI_LS_CLIENT_DECORATOR__(failingEncodeClient);
  const origReq = {
    $typeName: 'exa.language_server_pb.SendUserCascadeMessageRequest',
    cascadeId: '44444444-4444-4444-4444-444444444444',
    cascadeConfig: { $typeName: 'exa.cortex_pb.CascadeConfig', plannerConfig: { $typeName: 'exa.cortex_pb.CascadePlannerConfig' } }
  };
  const res = await wrappedFail.sendUserCascadeMessage(origReq);
  assert.equal(res.fallbackSucceeded, true);
  assert.equal(received.length, 2, 'must fall back once to original request after encode error');
  assert.notStrictEqual(received[0], origReq);
  assert.strictEqual(received[1], origReq, 'fallback send must pass unmodified original req');
  assert.equal(diagLogs.length, 1, 'must record one plugin diagnostic log on fallback');
  assert.equal(diagLogs[0].event, 'standalone_memory_inject_fallback');
  const serializedDiag = JSON.stringify(diagLogs) + '\n' + warnLogs.join('\n');
  assert.equal(serializedDiag.includes(secretMemoryText), false, 'logs must never contain memory notes');
  assert.equal(serializedDiag.includes(secretGuideText), false, 'logs must never contain guide content');

  // 2. 服务端 ConnectError 或 AbortError 不得重复发送第二条消息
  const serverErrCalls = [];
  const serverErrClient = {
    async sendUserCascadeMessage(req) {
      serverErrCalls.push(req);
      const err = new Error('unavailable');
      err.name = 'ConnectError';
      throw err;
    }
  };
  const wrappedServerErr = sandbox.__JETSKI_LS_CLIENT_DECORATOR__(serverErrClient);
  await assert.rejects(() => wrappedServerErr.sendUserCascadeMessage(origReq), /unavailable/);
  assert.equal(serverErrCalls.length, 1, 'server error must not trigger duplicate send');
});

test('plugin mode keeps standalone memory disabled and untouched', async () => {
  const collector = require('../lib/meter-collector');
  const status = await collector.projectMemoryRequest('https://127.0.0.1:49999', { action: 'standalone-status' }, { pluginMode: true });
  assert.deepEqual(status, { ok: true, enabled: false, supported: false });
  const prompt = await collector.projectMemoryRequest(
    'https://127.0.0.1:49999',
    { action: 'standalone-prompt', conversation: '55555555-5555-5555-5555-555555555555' },
    { pluginMode: true }
  );
  assert.deepEqual(prompt, { ok: true });
});
