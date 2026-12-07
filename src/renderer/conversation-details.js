function chatContextRows(data) {
  const aliases = {
    messages: ['chat messages','messages'], mcp:['mcp tools'], tools:['tools','system tools'],
    system:['system prompt','system instructions'], memory:['memory files','memories'],
    skills:['skills'], mcpInstructions:['mcp server instructions','mcp instructions'],
    rules:['rules'], plugins:['plugins'], agents:['subagents'],
    deferredMcp:['deferred mcp tools','mcp tools (deferred)'], deferredTools:['deferred tools','system tools (deferred)']
  };
  const rows = new Map();
  for (const item of data.groups || []) {
    const name=String(item.label || '').trim(), lower=name.toLowerCase();
    const key=Object.keys(aliases).find(key=>aliases[key].includes(lower)) || name;
    if (!key || item.tokens == null || !Number.isFinite(Number(item.tokens))) continue;
    const entry=rows.get(key) || {key,label:name,value:0,children:[],estimated:false};
    entry.value+=Number(item.tokens);
    if (Array.isArray(item.children)) entry.children.push(...item.children);
    rows.set(key,entry);
  }
  const rules=rows.get('rules');
  if (rules && !rows.has('memory')) {
    const files=rules.children.filter(c=>/(?:^|[/\\])(?:agy-project-memory|memory)\.md$/i.test(c.label));
    const sum=files.reduce((v,c)=>v+(Number(c.tokens)||0),0);
    if(files.length && sum<=rules.value) {
      rows.set('memory',{key:'memory',value:sum,children:files});
      rules.value-=sum; rules.children=rules.children.filter(c=>!files.includes(c));
    }
  }
  if (!rows.size) {
    const mappings={user:'messages',assistant:'messages',thinking:'messages',toolResults:'messages',system:'system',definitions:'tools',skills:'skills'};
    for (const item of data.estimates || []) {
      const key=mappings[item.key];
      if (!key || !(item.median>0)) continue;
      const row=rows.get(key) || {key,value:0,estimated:true,children:[]};
      row.value+=item.median; rows.set(key,row);
    }
  }
  const ordered=['messages','mcp','tools','system','memory','skills','mcpInstructions'];
  for(const key of rows.keys()) if (!ordered.includes(key) && !key.startsWith('deferred')) ordered.push(key);
  return [...ordered,'deferredMcp','deferredTools'].map(key=>rows.get(key) || {key,value:null,children:[]});
}

function createConversationDetails(deps) {
  if (typeof MutationObserver !== 'function' || typeof requestAnimationFrame !== 'function' || !document.body?.ownerDocument?.defaultView) return { dispose() {}, schedule() {} };
  const $ = (sel, scope = document) => scope.querySelector(sel);
  const tid = id => '[data-testid="' + id + '"]';
  const word = (zh, en, tw = zh) => deps.language() === 'zh-TW' ? tw : /^zh/i.test(deps.language()) ? zh : en;
  const el = (tag, cls, copy) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (copy != null) node.textContent = copy;
    return node;
  };
  const button = (label, action, cls = 'ag-ws-button') => {
    const node = el('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', event => { event.stopPropagation(); action(node); });
    return node;
  };
  const heading = label => el('h3', 'ag-ws-heading', label);

  let drawer, more, drawerWidth, stopSizing, contextTimer;
  let disposed = false, pluginBridge = false, frame = 0, previousRoute;
  let pressedTrigger;

  async function openRemoteControl() {
    closeDrawer();
    if (!$(tid('settings-sidebar'))) deps.openSettings();
    async function waitFor(selector) {
      for (let i = 0; i < 50 && !disposed; i++) {
        const node = $(selector);
        if (node) return node;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    const nav = await waitFor(tid('settings-nav-item-App'));
    if (!nav) return;
    nav.click();
    const target = await waitFor('#remote-control');
    if (!target) return;
    target.scrollIntoView({block: 'center', behavior: 'instant'});
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({preventScroll: true});
    target.dispatchEvent(new CustomEvent('ag-settings-target', { bubbles: true, composed: true }));
  }
  function closeDrawer() {
    if (!drawer) return;
    clearInterval(contextTimer);
    drawer.parentElement?.classList.remove('ag-ws-docked');
    drawer.remove();
    more?.removeAttribute('aria-pressed');
    drawer=null;
    more=null;
    stopSizing?.();
    stopSizing=null;
  }

  function folderLabel() {
    return word('未在文件夹内工作','Not working in a folder','未在資料夾內工作');
  }

  function environmentIcon(kind) {
    const paths={
      folder:'M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      cloud:'M6 18a4.5 4.5 0 0 1-.7-8.94A7 7 0 0 1 18.8 9.5 4.25 4.25 0 0 1 18 18Z',
      computer:'M3 5h18v12H3z M9 21h6m-3-4v4',
      remote:'M3 4h18v13H3z M9 21h6m-3-4v4 M7 11h8m-3-3 3 3-3 3'
    };
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
    svg.classList.add('ag-ws-env-icon'); path.setAttribute('d',paths[kind]);svg.append(path);return svg;
  }

  function mountDrawer(trigger) {
    closeDrawer();
    const sheet=trigger.closest('.agy-sheet') || $(tid('aux-pane-split'))?.closest('.agy-sheet') || $('.agy-sheet');
    const dock=sheet || document.getElementById('root')?.parentElement || document.body;
    const panel=el('aside','ag-ws-drawer ag-ws-surface');
    panel.setAttribute('aria-label',word('会话详情','Conversation details','對話詳情'));
    dock.classList.add('ag-ws-docked');
    if(!sheet) dock.classList.add('ag-ws-shell-fallback');
    const splitter=el('div','ag-ws-sash'); splitter.setAttribute('role','separator');
    splitter.setAttribute('aria-orientation','vertical');splitter.tabIndex=0;
    splitter.setAttribute('aria-label',word('调整会话详情宽度','Resize conversation details','調整對話詳情寬度'));
    panel.append(splitter);dock.append(panel);
    const resize=(value)=>{
      const total=dock.getBoundingClientRect().width || innerWidth;
      const min=Math.min(244,Math.floor(total*.48)),max=Math.max(min,Math.min(720,Math.floor(total*.65)));
      const width=Math.max(min,Math.min(max,value));
      panel.style.setProperty('--ag-ws-width',width+'px');
      splitter.setAttribute('aria-valuemin',min);splitter.setAttribute('aria-valuemax',max);splitter.setAttribute('aria-valuenow',width);
    };
    const fit=()=>{
      resize(drawerWidth || Math.min(390,Math.max(300,dock.clientWidth*.22)));
      const bounds=panel.getBoundingClientRect();
      const strip=[...dock.querySelectorAll('[data-side-panel-strip], [data-main-content-header]')].find(el=>el.getBoundingClientRect().height>0);
      const ref=strip?.getBoundingClientRect() || trigger.getBoundingClientRect();
      const bottom=Math.max(32,ref.bottom-bounds.top);
      const center=trigger.getBoundingClientRect();
      const topInset=Math.max(0,center.top+center.height/2-bounds.top-bottom/2);
      panel.style.setProperty('--ag-ws-head-height',bottom+'px');
      panel.style.setProperty('--ag-ws-head-inset',(topInset*2)+'px');
      const controls=[...document.querySelectorAll('[data-testid="toggle-aux-sidebar"],[data-testid="toggle-maximize-pane"]')].map(n=>n.getBoundingClientRect()).filter(r=>r.width>0 && r.left>bounds.left && r.top<bounds.top+bottom);
      panel.style.setProperty('--ag-ws-head-end',(controls.length?bounds.right-Math.min(...controls.map(r=>r.left))+6:12)+'px');
    };
    let drag;
    const end=()=>{drag=null;panel.classList.remove('ag-ws-dragging');};
    splitter.onpointerdown=e=>{
      if(e.button!==0)return;e.preventDefault();
      drag={x:e.clientX,width:panel.getBoundingClientRect().width};splitter.setPointerCapture(e.pointerId);panel.classList.add('ag-ws-dragging');
    };
    splitter.onpointermove=e=>{if(drag){resize(drag.width+drag.x-e.clientX);drawerWidth=Number(splitter.getAttribute('aria-valuenow'));}};
    splitter.onpointerup=splitter.onpointercancel=splitter.onlostpointercapture=end;
    splitter.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
      const delta=e.key==='Home'?-Infinity:e.key==='End'?Infinity:e.key==='ArrowLeft'?16:-16;
      resize(panel.getBoundingClientRect().width+delta);drawerWidth=Number(splitter.getAttribute('aria-valuenow'));
    };
    const observer=new ResizeObserver(fit);observer.observe(dock);observer.observe(panel);
    const layoutObserver=new MutationObserver(fit);
    layoutObserver.observe(dock,{attributes:true,subtree:true,attributeFilter:['data-side-panel-docked','data-aux-pane-open','data-side-panel-maximized']});
    fit();
    stopSizing=()=>{observer.disconnect();layoutObserver.disconnect();dock.classList.remove('ag-ws-shell-fallback');};
    drawer=panel;more=trigger;trigger.setAttribute('aria-pressed','true');
    const content=el('div','ag-ws-drawer-scroll');panel.append(content);
    installDrawer(content,trigger);
  }

  // Read the native extension menu for this pane. Reopen it on activation so
  // Antigravity keeps ownership of plugin availability, icons and launch actions.
  async function nativePluginItems(trigger,onItems) {
    if(!trigger.matches(tid('titlebar-more-actions'))) {onItems([]);return true;}
    if(pluginBridge)return false;
    pluginBridge=true;
    const wait=async(find)=>{
      for(let i=0;i<24;i++){const value=find();if(value)return value;await new Promise(r=>setTimeout(r,20));}
    };
    const popup=control=>document.getElementById(control.getAttribute('aria-controls') || '') ||
      (control.id && [...document.querySelectorAll('[role="menu"]')].find(m=>m.getAttribute('aria-labelledby')===control.id));
    const key=(node,value)=>node.dispatchEvent(new KeyboardEvent('keydown',{key:value,code:value,bubbles:true,cancelable:true}));
    let menu,sub,entry;
    try {
      if(trigger.getAttribute('aria-expanded')!=='true')trigger.click();
      menu=await wait(()=>popup(trigger));
      if(!menu)return false;
      menu.classList.add('ag-ws-menu-source');
      entry=$(tid('plugins-submenu-trigger'),menu);
      if(!entry){onItems([]);return true;}
      entry.focus({preventScroll:true});key(entry,'ArrowRight');
      const nodes=()=>popup(entry) || [...document.querySelectorAll('[role="menu"]')].find(m=>
        m!==menu && $(tid('plugins-submenu-item')+','+tid('plugins-submenu-mcp-app-item')+','+tid('plugins-submenu-empty'),m));
      sub=await wait(nodes);
      if(!sub){entry.click();sub=await wait(nodes);}
      if(!sub)return false;
      sub.classList.add('ag-ws-menu-source');
      onItems([...sub.querySelectorAll(tid('plugins-submenu-item')+','+tid('plugins-submenu-mcp-app-item'))]);
      return true;
    }finally{
      if(sub?.isConnected)key(sub,'Escape');
      if(menu?.isConnected)key(menu,'Escape');
      if(trigger.getAttribute('aria-expanded')==='true')trigger.click();
      menu?.classList.remove('ag-ws-menu-source');sub?.classList.remove('ag-ws-menu-source');
      pluginBridge=false;
    }
  }
  function renderDrawerContext(box, sid, menu) {
    const colors={messages:'#357bea',mcp:'#fb722c',tools:'#13ad89',system:'#efa900',memory:'#888',skills:'#9c9c9c',mcpInstructions:'#888',buffer:'#b8b8b8',free:'#e3e3e3'};
    const labels={
      messages:word('消息','Messages','訊息'),mcp:word('MCP 工具','MCP tools'),tools:word('系统工具','System tools','系統工具'),
      system:word('系统提示词','System prompt','系統提示詞'),memory:word('记忆文件','Memory files','記憶檔案'),skills:'Skills',
      mcpInstructions:word('MCP 服务器指令','MCP server instructions','MCP 伺服器指令'),rules:word('项目规则','Project rules','專案規則'),
      plugins:word('插件','Plugins','外掛程式'),agents:word('子代理','Subagents'),buffer:word('自动压缩缓冲区','Auto-compaction buffer','自動壓縮緩衝區'),
      free:word('可用空间','Available space','可用空間'),deferredMcp:word('MCP 工具（延迟加载）','MCP tools (deferred)','MCP 工具（延遲載入）'),
      deferredTools:word('系统工具（延迟加载）','System tools (deferred)','系統工具（延遲載入）')
    };
    const number=new Intl.NumberFormat(deps.language(),{notation:'compact',maximumFractionDigits:1});
    const fmt=n=>n==null?'—':number.format(n);
    const pct=(n,total)=>n==null || !(total>0)?'—':(100*n/total).toLocaleString(deps.language(),{maximumFractionDigits:1})+'%';
    let previous='',busy=false;
    function draw(force=false) {
      if(!menu.isConnected || (busy && !force)) return;
      const data=deps.context(sid) || {};
      const {used,limit,threshold,automatic}=data;
      const rows=chatContextRows(data);
      const signature=JSON.stringify([used,limit,threshold,automatic,data.canCompact,rows]);
      if(!force && (signature===previous || box.contains(document.activeElement))) return;
      previous=signature;
      const opened=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.group));
      box.replaceChildren(heading(word('上下文','Context','上下文')));
      const title=el('div','ag-ws-line ag-ws-ctx-title');
      title.append(el('span','',word('已使用 ','Used ','已使用 ')+pct(used,limit)),el('span','ag-ws-muted',fmt(used)+' / '+fmt(limit)));
      box.append(title);
      const gauge=el('div','ag-ws-context-bar'); gauge.setAttribute('aria-label',title.textContent); box.append(gauge);
      const fill=(value,color)=>{
        if(!(limit>0 && value>0)) return;
        const segment=el('i'); segment.style.width=Math.max(0,100*value/limit)+'%';segment.style.background=color;gauge.append(segment);
      };
      // Scale imperfect component totals to the observed used width. Labels retain their original counts.
      const segments=rows.filter(r=>!r.key.startsWith('deferred') && r.value>0);
      const sum=segments.reduce((n,r)=>n+r.value,0);
      if(used!=null && limit>0){
        const scale=sum>used?used/sum:1;
        for(const r of segments) fill(r.value*scale,colors[r.key]||'#959595');
        fill(Math.max(0,used-sum),'#92baf4');
      }
      const target=limit>0 && automatic?Math.round(limit*threshold/100):null;
      const rawFree=used!=null && limit>0?Math.max(0,limit-used):null;
      const reserve=rawFree==null?null:target==null?0:Math.min(rawFree,limit-target);
      const free=rawFree==null?null:rawFree-reserve;
      fill(reserve,colors.buffer);
      const line=el('label','ag-ws-line ag-ws-ctx-threshold');
      line.append(el('span','',word('自动压缩阈值','Auto-compaction threshold','自動壓縮閾值')));
      const select=el('select');select.setAttribute('aria-label',line.textContent);
      const off=el('option','',word('关闭','Off','關閉'));off.value='off';select.append(off);
      for(const value of [...new Set([50,65,75,85,90,95,99,threshold].filter(Number.isInteger))].sort((a,b)=>a-b)){
        const o=el('option','',(limit?fmt(Math.round(limit*value/100))+' · ':'')+value+'%');o.value=String(value);select.append(o);
      }
      select.value=automatic?String(threshold):'off'; select.disabled=typeof deps.setThreshold!=='function';
      select.onchange=async()=>{
        busy=true;select.disabled=true;
        let result;
        try {result=await deps.setThreshold(select.value==='off'?null:Number(select.value));}
        finally {busy=false;draw(true);}
        if(!result?.ok)box.append(el('small','ag-ws-error',word('阈值保存失败','Could not save threshold','閾值儲存失敗')));
      };
      line.append(select);box.append(line,el('small','ag-ws-muted',word('阈值越低，Antigravity 越早整理较早的消息。','Lower thresholds compact earlier messages sooner.','閾值越低，Antigravity 越早整理先前的訊息。')));
      function metric(row){
        const item=el('div','ag-ws-ctx-metric'); item.dataset.group=row.key;
        const dot=el('i');dot.style.background=colors[row.key] || '#aaa';
        const label=labels[row.key] || row.label || row.key;
        const value=(row.estimated?'≈ ':'')+fmt(row.value);
        item.append(dot,el('span','',label),el('span','',value),el('span','',row.key.startsWith('deferred')?'—':pct(row.value,limit)));
        return item;
      }
      const list=el('div','ag-ws-ctx-metrics');
      for(const row of rows.filter(r=>!r.key.startsWith('deferred')))list.append(metric(row));
      list.append(metric({key:'buffer',value:reserve}),metric({key:'free',value:free}));
      for(const row of rows.filter(r=>r.key.startsWith('deferred')))list.append(metric(row));
      box.append(list);
      for(const row of rows.filter(r=>r.children.length)){
        const details=el('details','ag-ws-ctx-details');details.dataset.group=row.key;details.open=opened.has(row.key);
        const summary=el('summary','',(labels[row.key] || row.label)+' · '+row.children.length);details.append(summary);
        for(const child of row.children){
          const item=el('div','ag-ws-line');item.append(el('span','',child.label),el('span','ag-ws-muted',fmt(child.tokens)));details.append(item);
        }
        box.append(details);
      }
      const footer=el('div','ag-ws-line ag-ws-ctx-footer');
      const remaining=target!=null && used!=null ? Math.max(0,target-used):null;
      footer.append(el('span','ag-ws-muted',automatic?word('距离自动压缩还剩 ','Until compaction: ','距離自動壓縮還剩 ')+fmt(remaining):word('自动压缩已关闭','Auto-compaction is off','自動壓縮已關閉')));
      const compact=button(word('压缩会话','Compact chat','壓縮對話'),async()=>{
        busy=true;compact.disabled=true;
        let ok=false;
        try{ok=await deps.compact(sid);}finally{busy=false;draw(true);}
        if(!ok && box.isConnected)box.append(el('small','ag-ws-muted',word('请在当前本地会话空闲、输入框为空时重试。','Retry in an idle local chat with an empty composer.','請在本機對話閒置、輸入框為空時重試。')));
      });
      compact.disabled=!data.canCompact;footer.append(compact);box.append(footer);
    }
    draw();
    if(sid) Promise.resolve(deps.refreshContext?.(sid)).then(()=>draw()).catch(()=>{});
    return draw;
  }
  function installDrawer(menu, trigger) {
    const intro=el('section','ag-ws-intro'), title=el('header','ag-ws-line');
    title.append(heading(word('会话详情','Conversation details','對話詳情')),button('×',closeDrawer)); title.lastChild.setAttribute('aria-label',word('关闭','Close','關閉'));
    if (trigger.matches(tid('titlebar-more-actions'))) {
      const nativeMenu = button('⋮', () => trigger.click());
      nativeMenu.title = word('更多操作', 'More actions', '更多操作');
      nativeMenu.setAttribute('aria-label', nativeMenu.title);
      title.insertBefore(nativeMenu, title.lastChild);
      title.firstChild.style.marginInlineEnd = 'auto';
    }
    const scope=trigger.closest('[data-pane-id]') || document;

    const environment=el('div','ag-ws-section'); environment.append(heading(word('环境','Environment','環境')));
    const location = $(tid('location-selector-trigger'),scope) || $(tid('location-selector-trigger'));
    const sid=deps.conversation(trigger);
    const info=deps.environment(sid);
    const remote=info.remote || /cloud|remote|ssh|远程|遠端/i.test((location?.getAttribute('aria-label')||'')+' '+(location?.textContent||''));

    const projectControl=$(tid('project-selector-trigger'),scope) || $(tid('project-selector-trigger'));
    const folderHint=(projectControl?.getAttribute('aria-label') || '').match(/\(((?:[a-z]:[\\/]|\/|\\\\).*)\)\s*$/i)?.[1];
    const rawProject=projectControl?.textContent?.trim() || '';
    const project=/^(?:no project|outside of projects?|无项目|無專案|未选择项目)$/i.test(rawProject) ? '' : rawProject;
    const where=el('p','ag-ws-place ag-ws-env-row');
    const setPlace=path=>{
      const label=remote?'cloud':path || folderLabel();
      where.replaceChildren(environmentIcon(remote?'cloud':path?'folder':'computer'),el('span','',label));where.title=label;
    };
    setPlace(info.path || folderHint || project);
    environment.append(where);
    const addAction=(icon,label,action)=>{
      const node=button(label,action,'ag-ws-action ag-ws-env-row');node.prepend(environmentIcon(icon));environment.append(node);
    };
    // Optional environment actions can mount here without owning the drawer.
    document.dispatchEvent(new CustomEvent('ag-conversation-environment', {
      detail: { container: environment, conversation: sid, remote, close: closeDrawer }
    }));
    addAction('remote','Remote Control',openRemoteControl);
    const ctx=el('div','ag-ws-section ag-ws-context');
    title.classList.add('ag-ws-drawer-head');
    menu.before(title);
    intro.append(environment,ctx);
    menu.prepend(intro);
    const drawContext=renderDrawerContext(ctx,sid,menu);
    clearInterval(contextTimer);
    contextTimer=setInterval(()=>{if(menu.isConnected && drawer?.contains(menu)){drawContext();showOutputs();}else clearInterval(contextTimer);},2000);
    const plugins=el('section','ag-ws-section');
    plugins.append(heading(word('插件','Plugins','外掛程式')));menu.append(plugins);
    const entries=el('div','ag-ws-plugin-list'); plugins.append(entries);
    const pluginName=item=>item.querySelector('.truncate')?.textContent.trim() || item.textContent.trim();
    const pluginKey=item=>[item.dataset.testid,item.dataset.sidecarId || '',pluginName(item)].join('/');
    const showPlugins=async()=>{
      const empty=()=>entries.replaceChildren(el('small','ag-ws-muted',word('当前会话没有可用插件','No plugins available in this chat','目前對話沒有可用外掛程式')));
      entries.textContent='';
      const ok=await nativePluginItems(trigger,items=>{
        if(!entries.isConnected)return;
        if(!items.length){empty();return;}
        for(const item of items){
          const id=pluginKey(item);
          const btn=button(pluginName(item),async()=>{
            const opened=await nativePluginItems(trigger,current=>{
              const match=current.find(it=>pluginKey(it)===id);
              if(match)match.click();else void setTimeout(showPlugins,0);
            });
            if(!opened && entries.isConnected)void showPlugins();
          },'ag-ws-action ag-ws-plugin');
          const icon=item.firstElementChild;
          if(icon && icon!==item.querySelector('.truncate') && icon.querySelector('img,svg')){
            const copy=icon.cloneNode(true);copy.setAttribute('aria-hidden','true');btn.prepend(copy);
          }
          entries.append(btn);
        }
      });
      if(!ok && entries.isConnected) entries.replaceChildren(button(word('重新读取插件','Reload plugins','重新讀取外掛程式'),showPlugins,'ag-ws-action'));
    };
    queueMicrotask(()=>{if(entries.isConnected)void showPlugins();});
    const connectors=el('section','ag-ws-section'); connectors.append(heading(word('连接器','Connectors','連接器')));
    menu.append(connectors);
    const outputs=el('section','ag-ws-section');
    connectors.after(outputs);
    let outputKey, showAll=false;
    const showOutputs=()=>{
      const files=deps.outputs?.(sid) || [], key=JSON.stringify([showAll,files]);
      if(key===outputKey)return;
      outputKey=key;outputs.hidden=!files.length;outputs.replaceChildren();
      if(!files.length)return;
      outputs.append(heading(word('输出内容','Outputs','輸出內容')));
      for(const path of (showAll?files:files.slice(0,5))){
        const file=el('p','ag-ws-output',path.split(/[\\/]/).pop());file.title=path;outputs.append(file);
      }
      if(files.length>5)outputs.append(button(showAll?word('收起','Show less','收起'):word('显示更多','Show more','顯示更多'),()=>{showAll=!showAll;showOutputs();}));
    };
    showOutputs();
    Promise.resolve(remote ? { ok:false } : deps.connectors()).catch(() => ({ok:false})).then(res=>{
      if(!connectors.isConnected) return;
      if (res.ok && res.connectors?.length) for(const name of res.connectors) connectors.append(el('p','',name));
      else connectors.append(el('p','ag-ws-muted',res.ok ? word('尚未配置连接器','No connectors configured','尚未設定連接器') : word('无法读取连接器','Connectors unavailable','無法讀取連接器')));
    });
  }
  function sync() {
    frame=0; if (disposed) return;
    const currentRoute = deps.conversation();
    if (drawer && previousRoute !== currentRoute) closeDrawer();
    previousRoute = currentRoute;
    if(drawer && !drawer.isConnected)closeDrawer();
    for(const toolbar of document.querySelectorAll(tid('pane-titlebar-toolbar'))){
      const native=$(tid('titlebar-more-actions'),toolbar.parentElement),old=$('.ag-ws-fallback',toolbar);
      if(native){old?.remove();continue;}
      if(!old){
        const trigger=button('⋮',node=>drawer?closeDrawer():mountDrawer(node),'ag-ws-button ag-ws-fallback');
        trigger.setAttribute('aria-label',word('会话详情','Conversation details','對話詳情'));toolbar.append(trigger);
      }
    }
  }
  function schedule(){ if(!disposed && !frame) frame=requestAnimationFrame(sync); }
  const key = event => {
    if (event.key === 'Escape' && drawer?.contains(event.target)) {
      const trigger = more;
      closeDrawer();
      trigger?.focus();
    }
  };
  const triggerEvents=['pointerdown','mousedown','pointerup','mouseup','click','keydown'];
  const onMore=event=>{
    const trigger=event.target.closest?.(tid('titlebar-more-actions'));
    if(!trigger || (pluginBridge && !event.isTrusted) || (event.button!=null && event.button!==0))return;
    // Native callers also use .click() to reach their menu (e.g. Archive).
    if(event.type==='pointerdown') pressedTrigger=trigger;
    if(event.type==='click') {
      const userActivation = event.isTrusted || pressedTrigger===trigger;
      pressedTrigger = null;
      if(!userActivation) return;
    }
    if(event.type==='keydown' && !['Enter',' '].includes(event.key))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(event.type==='click' || (event.type==='keydown' && !event.repeat)){
      if(drawer && more===trigger)closeDrawer();else mountDrawer(trigger);
    }
  };
  for(const event of triggerEvents)document.addEventListener(event,onMore,true);

  const watch = [tid('pane-titlebar-toolbar'), tid('titlebar-more-actions'), '[data-cascade-id]'].join(',');
  const observer = new MutationObserver(records => {
    if (records.some(r => r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes]
        .some(n => n.matches?.(watch) || n.querySelector?.(watch)))) schedule();
  });
  observer.observe(document.body,{subtree:true, childList:true, attributes:true, attributeFilter:['data-cascade-id']});
  document.addEventListener('keydown',key,true);
  const style=el('style');
  style.textContent=conversationDetailsCss;
  document.head.append(style);
  sync();
  return {schedule, dispose(){
    disposed=true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    closeDrawer();
    style.remove();
    document.querySelectorAll('.ag-ws-fallback').forEach(n=>n.remove());
    document.removeEventListener('keydown',key,true);
    for(const event of triggerEvents)document.removeEventListener(event,onMore,true);
  }};
}

const conversationDetailsCss = `
.ag-ws-surface{box-sizing:border-box;color:var(--foreground,CanvasText);background:var(--background,Canvas);font:inherit}
.ag-ws-line{display:flex;align-items:center;justify-content:space-between;gap:6px}
.ag-ws-heading{font-size:inherit;font-weight:600;line-height:1.45;margin:0}
.ag-ws-button,.ag-ws-action{font:inherit;cursor:pointer;text-align:start;padding:4px 8px;border-radius:7px}
.ag-ws-action{display:block;width:100%;padding:7px 8px}
.ag-ws-button:hover,.ag-ws-action:hover{background:var(--secondary,#8882);color:var(--foreground,currentColor)}
.ag-ws-muted{color:var(--muted-foreground,GrayText)}
.ag-ws-section{border-top:1px solid var(--border,#8884);margin-top:10px;padding-top:10px}
.ag-ws-error{color:#c84942}
.ag-ws-docked{min-width:0}.ag-ws-shell-fallback{display:flex!important;flex-direction:row!important}.ag-ws-shell-fallback>#root,.ag-ws-docked>[data-testid="aux-pane-split"]{min-width:0;flex:1 1 0%}.ag-ws-drawer{position:relative;align-self:stretch;width:var(--ag-ws-width);min-width:0;flex:0 0 var(--ag-ws-width);height:100%;border:0;border-inline-start:1px solid var(--border,#8884);border-radius:0;overflow:visible;z-index:1}.ag-ws-drawer{display:flex;flex-direction:column}.ag-ws-drawer-head{box-sizing:border-box;min-height:var(--ag-ws-head-height,40px);height:var(--ag-ws-head-height,40px);flex:none;padding:var(--ag-ws-head-inset,0px) var(--ag-ws-head-end,12px) 0 16px;border-bottom:1px solid var(--border,#8884);background:var(--shell-canvas,var(--background,Canvas))}.ag-ws-drawer-head h3{line-height:1}.ag-ws-drawer-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:14px 16px;box-sizing:border-box}.ag-ws-sash{position:absolute;inset:0 auto 0 -4px;width:8px;cursor:col-resize;touch-action:none;z-index:2}.ag-ws-sash:is(:hover,:focus-visible)::after,.ag-ws-dragging .ag-ws-sash::after{content:'';position:absolute;inset:0 3px;background:var(--primary,#4783d4)}.ag-ws-dragging::after{content:'';position:fixed;inset:0;z-index:1;cursor:col-resize}.ag-ws-menu-source{opacity:0!important;pointer-events:none!important}.ag-ws-drawer .ag-ws-section p{margin:6px 0;font-size:13px}.ag-ws-env-row,.ag-ws-plugin{display:flex;align-items:center;gap:10px;width:100%;min-height:32px}.ag-ws-drawer .ag-ws-env-row{padding:4px 6px;margin:0}.ag-ws-env-icon{width:16px;height:16px;flex-shrink:0;color:var(--muted-foreground,GrayText)}.ag-ws-env-row span{min-width:0;overflow-wrap:anywhere}
.ag-ws-context{font-size:13px}.ag-ws-ctx-title{margin:12px 0 4px;font-variant-numeric:tabular-nums}.ag-ws-context-bar{height:5px;border-radius:4px;overflow:hidden;background:var(--border,#8884);display:flex;gap:0}.ag-ws-context-bar i{display:block;flex-shrink:0;border-right:1px solid var(--background,Canvas)}.ag-ws-ctx-threshold{margin:10px 0 3px}.ag-ws-ctx-threshold select{background:var(--background,Canvas);color:inherit;border:0;text-align:end;max-width:48%;cursor:pointer}.ag-ws-context>small{display:block}.ag-ws-ctx-metrics{margin:10px 0 8px;display:grid;gap:4px}.ag-ws-ctx-metric{display:grid;grid-template-columns:10px minmax(0,1fr) max-content 50px;gap:7px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums}.ag-ws-ctx-metric>i{width:9px;height:9px;border-radius:2px}.ag-ws-ctx-metric>span:nth-last-child(-n+2){text-align:end}.ag-ws-ctx-metric[data-group="buffer"]{margin-top:7px}.ag-ws-ctx-details summary{cursor:pointer;padding:3px 0;color:color-mix(in srgb,var(--foreground,CanvasText) 64%,var(--background,Canvas))}.ag-ws-ctx-details summary:is(:hover,:focus-visible){color:var(--foreground,CanvasText)}.ag-ws-ctx-details .ag-ws-line{padding:2px 0 2px 14px;overflow-wrap:anywhere}.ag-ws-ctx-footer{margin:10px 0 0}.ag-ws-ctx-footer button{background:var(--secondary,#8882)}.ag-ws-ctx-footer button:disabled{opacity:.5;cursor:default}
.ag-ws-place{overflow-wrap:anywhere}`;
