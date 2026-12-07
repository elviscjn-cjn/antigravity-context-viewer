'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { manageProjectMemory } = require('./meter-storage');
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
    return require('./meter-collector').projectMemoryRequest('https://127.0.0.1:49999',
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
  const call=req=>require('./meter-collector').projectMemoryRequest('https://127.0.0.1:49189',req,options);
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


test('Chromium manages dated project notes from General and conversation details',t=>{
  const browser=[process.env.AG_CM_TEST_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p && fs.existsSync(p));
  if(!browser) return t.skip('Chromium unavailable');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'agy-workspace-controls-')); t.after(()=>fs.rmSync(tmp,{force:true,recursive:true,maxRetries:3}));
  const file=path.join(tmp,'ui.html');
  const html='<section id="env"></section><div data-testid="settings-sidebar"><button data-testid="settings-nav-item-General">General</button></div><section id="agent-permissions"></section>';
  const driver=async function(){
    window.addEventListener('error',e=>{window.driverError=e.message;});
    const q=s=>document.querySelector(s), assert=(v,k)=>{if(!v)throw Error(k);};
    let enabled=false;
    const datedNotes = [
      {id:'old',source:'agent',day:'2026-12-03',at:10,title:'First learning',text:'# First learning',path:'test/folder/.agents/project-memory/2026-12-03-first.md'},
      {id:'new',source:'agent',day:'2026-12-05',at:20,title:'Second learning',text:'# Second learning\n\n- **Why**: Shape survives printing.',path:'test/folder/.agents/project-memory/2026-12-05-second.md'}
    ];
    const tick=()=>new Promise(r=>setTimeout(r,20));
    const controller=createProjectMemory({language:()=>'zh-CN',conversation:()=>'sid',openSettings(){}, request:async r=>{
      if(r.action==='toggle')enabled=r.enabled;
      if(r.action==='edit'){
        const note=datedNotes.find(n=>n.id===r.id);
        assert(note?.text===r.previous,'edit preserves previous note');note.text=r.text;
      }
      if(r.action==='delete')datedNotes.splice(datedNotes.findIndex(n=>n.id===r.id),1);
      return {ok:true,enabled,project:'Project A',notes:enabled?datedNotes:[]};
    }});
    document.dispatchEvent(new CustomEvent('ag-conversation-environment', {detail:{container:q('#env'),conversation:'sid',close(){}}}));
    await tick();
    const toggle=q('#env input');
    toggle.click(); await tick(); assert(enabled && toggle.checked,'one-click enable');
    toggle.click(); await tick(); assert(!enabled,'one-click pause');
    q('#env button').click(); await tick();
    assert(q('dialog').textContent.includes('记忆已关闭'),'off state');
    q('.ag-ws-notes button').click(); await new Promise(r=>setTimeout(r,10));
    assert(q('dialog').textContent.includes('自动记忆已开启'),'on state');
    const detailButton=label=>[...document.querySelectorAll('.ag-ws-detail button')].find(b=>b.textContent===label);
    assert([...document.querySelectorAll('.ag-ws-note-day')].map(e=>e.textContent).join(',')==='2026年12月5日,2026年12月3日','date groups newest first');
    assert(q('.ag-ws-note-path').textContent.endsWith('2026-12-05-second.md') && q('.ag-ws-note-body strong').textContent==='Why','agent Markdown detail');
    detailButton('编辑').click();
    q('.ag-ws-detail textarea').value='# Second learning\nUpdated fact';detailButton('保存').click();await tick();
    assert(q('.ag-ws-note-body').textContent.includes('Updated fact'),'edited Markdown shown');
    document.querySelectorAll('.ag-ws-note')[1].click();detailButton('删除').click();detailButton('确认删除').click();await tick();
    assert(document.querySelectorAll('.ag-ws-note-day').length===1 && q('.ag-ws-note').textContent==='Second learning','delete refreshes selection and date groups');
    [...document.querySelectorAll('dialog button')].find(b=>b.textContent==='在设置中更改').click();
    await new Promise(r=>setTimeout(r,40)); assert(document.activeElement===q('#ag-ws-memory-setting'),'focus the setting');
    const generalManage=[...q('#ag-ws-memory-setting').querySelectorAll('button')].find(b=>b.textContent==='管理记忆');
    generalManage.click();await tick();
    assert(q('dialog')?.textContent.includes('自动记忆已开启'),'manage memory directly from General');
    controller.dispose();
  };
  const ui=fs.readFileSync(path.join(__dirname,'src/renderer/project-memory.js'),'utf8');
  fs.writeFileSync(file,html+'<script>'+ui+'\n;('+driver.toString()+')().then(()=>document.body.textContent="WORKSPACE_TEST_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>');
  const run=spawnSync(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+path.join(tmp,'profile'),'--virtual-time-budget=3000','--dump-dom',require('node:url').pathToFileURL(file).href],{encoding:'utf8',timeout:30000,maxBuffer:2e6});
  assert.match(run.stdout||'',/<body>WORKSPACE_TEST_PASSED<\/body>/,String(run.stdout||run.stderr).slice(-600));
});
