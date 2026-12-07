'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync }=require('node:child_process');
const ui=fs.readFileSync(path.join(__dirname,'src/renderer/conversation-details.js'),'utf8');

test('connector discovery exposes names only and distinguishes missing and unreadable configuration', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidebar-connectors-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const read = () => require('./meter-storage').getConnectorNames(root);
  assert.deepEqual(await read(), {ok:true, connectors:[]});
  const dir = path.join(root,'.gemini','config');
  fs.mkdirSync(dir,{recursive:true});
  const file = path.join(dir,'mcp_config.json');
  fs.writeFileSync(file, JSON.stringify({mcpServers:{Example:{command:'private-command',env:{value:'private-value'}}}}));
  assert.deepEqual(await read(), {ok:true, connectors:['Example']});
  fs.writeFileSync(file, '{');
  assert.deepEqual(await read(), {ok:false});
});
test('conversation details dock alongside plugins, retain native menu access and locate Remote Control',t=>{
  const browser=[process.env.AG_CM_TEST_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p && fs.existsSync(p));
  if(!browser) return t.skip('Chromium unavailable');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'agy-workspace-controls-')); t.after(()=>fs.rmSync(tmp,{force:true,recursive:true,maxRetries:3}));
  const file=path.join(tmp,'ui.html');
  const html = '<div class="agy-sheet" style="display:flex;width:900px;height:370px"><div data-testid="aux-pane-split"><div data-testid="pane-titlebar-toolbar"><button id="more" data-testid="titlebar-more-actions" aria-expanded="false">More</button><button id="aux">Aux</button></div><div id="pluginPane" hidden>Swarm pane</div></div></div><div data-testid="settings-sidebar"><button data-testid="settings-nav-item-App" onclick="window.appVisits=(window.appVisits||0)+1">App</button></div><section id="remote-control">Remote Control<input type="checkbox"></section>';
  const driver=async function(){
    window.addEventListener('error',e=>{window.driverError=e.message;});
    const q=s=>document.querySelector(s), assert=(v,k)=>{if(!v)throw Error(k);};
    let threshold=85, compacted=false, remote=false;
    const action=text=>[...document.querySelectorAll('.ag-ws-intro button')].find(b=>b.textContent.includes(text));
    const tick=()=>new Promise(r=>setTimeout(r,20));
    const controller=createConversationDetails({
      language:()=>'zh-CN',conversation:()=>'sid',
      context:()=>({used:123,limit:1000,threshold,automatic:true,canCompact:true,groups:[{label:'MCP tools',tokens:23,children:[{label:'lookup',tokens:23}]},{label:'Messages',tokens:100}]}),
      setThreshold:async v=>{threshold=v;return {ok:true};},
      compact:async()=>{compacted=true;return true;},openSettings(){},
      environment:()=>({path:'test/folder',remote}),outputs:()=>['out/notes.md'],
      connectors:()=>({ok:true,connectors:['Example']})
    });
    const nativeClose=()=>{q('#menu')?.remove();q('#sub')?.remove();q('#more').setAttribute('aria-expanded','false');};
    q('#more').onclick=()=>{
      if(q('#menu'))return nativeClose();
      q('#more').setAttribute('aria-expanded','true');q('#more').setAttribute('aria-controls','menu');
      const menu=document.createElement('div');menu.id='menu';menu.setAttribute('role','menu');document.body.append(menu);
      menu.innerHTML='<button data-testid="conversation-rename-menu-item">Rename</button><button data-testid="plugins-submenu-trigger" aria-controls="sub">Plugins</button>';
      menu.onkeydown=e=>{
        if(e.key==='Escape')return nativeClose();
        if(e.key!=='ArrowRight')return;
        const sub=document.createElement('div');sub.id='sub';sub.setAttribute('role','menu');document.body.append(sub);
        sub.innerHTML='<button data-testid="plugins-submenu-item" data-sidecar-id="swarm"><span class="truncate">Swarm</span></button>';
        sub.firstElementChild.onclick=()=>{q('#pluginPane').hidden=false;nativeClose();};
      };
    };
    q('#aux').onclick=()=>{q('#pluginPane').hidden=!q('#pluginPane').hidden;};
    const toggle=()=>{q('#more').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));q('#more').click();};
    const openDetails=async()=>{toggle();await tick();};
    q('#more').click();assert(q('#menu') && !q('.ag-ws-drawer'),'original native action');nativeClose();
    await openDetails();
    assert(q('.ag-ws-plugin').textContent==='Swarm' && !q('.ag-ws-drawer [data-testid="conversation-rename-menu-item"]'),'flat plugin list');
    q('.ag-ws-plugin').click();await tick();
    assert(!q('#pluginPane').hidden && q('.ag-ws-drawer') && !q('#menu'),'independent panels');
    const side=q('.ag-ws-drawer'),pane=q('[data-testid="aux-pane-split"]'),sash=q('.ag-ws-sash');
    const width=side.offsetWidth;sash.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
    assert(side.offsetWidth>width && pane.getBoundingClientRect().right<=side.getBoundingClientRect().left+1,'resizable adjacent panels');
    q('#aux').click();assert(side.isConnected && q('#pluginPane').hidden,'close aux only');
    q('#aux').click();toggle();assert(!side.isConnected && !q('#pluginPane').hidden,'close details only');
    await openDetails();assert(q('.ag-ws-env-row svg') && !q('[role=menu]'),'native menu dismissed');
    assert(q('.ag-ws-place').textContent==='test/folder','local path');
    assert(q('.ag-ws-ctx-title').textContent.includes('12.3%'),'actual context usage');
    assert(q('.ag-ws-ctx-metric[data-group="mcp"]').textContent.includes('2.3%'),'category share');
    const details=q('.ag-ws-ctx-details');details.querySelector('summary').click();assert(details.open && details.textContent.includes('lookup'),'expand tools');
    q('.ag-ws-ctx-threshold select').value='65';q('.ag-ws-ctx-threshold select').dispatchEvent(new Event('change'));await tick();assert(threshold===65,'threshold');
    q('.ag-ws-ctx-footer button').click();await tick();assert(compacted,'compact action');
    assert(q('.ag-ws-output').textContent==='notes.md','outputs');
    action('Remote Control').click();await tick();
    assert(window.appVisits===1 && document.activeElement===q('#remote-control') && !q('#remote-control input').checked,'remote settings locator');
    remote=true;await openDetails();assert(q('.ag-ws-place').textContent==='cloud','remote environment');
    controller.dispose();
  };
  fs.writeFileSync(file,html+'<script>'+ui+'\n;('+driver.toString()+')().then(()=>document.body.textContent="WORKSPACE_TEST_PASSED").catch(e=>document.body.textContent="FAIL "+e.stack);</script>');
  const run=spawnSync(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+path.join(tmp,'profile'),'--virtual-time-budget=3000','--dump-dom',require('node:url').pathToFileURL(file).href],{encoding:'utf8',timeout:30000,maxBuffer:2e6});
  assert.match(run.stdout||'',/<body>WORKSPACE_TEST_PASSED<\/body>/,String(run.stdout||run.stderr).slice(-600));
});
