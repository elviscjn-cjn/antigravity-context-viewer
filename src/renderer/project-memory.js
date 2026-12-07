function createProjectMemory(deps) {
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
  const memoryTitle = () => word('项目内记忆', 'Project memory', '專案內記憶');
  const disabledCopy = () => word('记忆已关闭。已保存的笔记会保留。关闭期间暂停保存和使用。', 'Memory is off. Saved notes are kept. Collection and recall are paused.', '記憶已關閉。已儲存的筆記會保留。關閉期間暫停儲存和使用。');
  const noProject = () => word('打开本地项目中的对话后即可设置记忆。', 'Open a conversation in a local project to configure memory.', '開啟本機專案中的對話後即可設定記憶。');
  const fail = code => code === 'no-project' ? noProject() : code === 'conflict' ? word('内容已改变或规则文件冲突，请重新打开。', 'The notes changed or the rule file is in conflict. Reopen to refresh.') : word('无法读取或保存项目记忆。', 'Could not read or save project memory.');
  let modal, row, rowKey, frame, disposed = false;
  function memoryDraft() {
    // Identify the blank composer's selection; the backend resolves the folder from the native project registry.
    const all = document.querySelectorAll(tid('project-selector-trigger'));
    const candidates = all.length > 1 ? [...all].filter(n => n.getClientRects().length) : all;
    if (candidates.length !== 1) return null;
    const project = candidates[0], location = $(tid('location-selector-trigger'),project.closest('[data-pane-id]') || document);
    if (!location) return null;
    const remote = /cloud|remote|ssh|远程|遠端/i.test([location.textContent,location.getAttribute('aria-label')].join(' '));
    const label = project.getAttribute('aria-label') || '';
    const display = project.querySelector('.truncate')?.textContent.trim() || project.textContent.trim();
    const standalone = !project.querySelector('[data-project-icon]') &&
      (label === 'Select project, current: No Project' || display === 'No Project' || ['无项目','無專案'].includes(display));
    const name = display;
    return {kind:standalone?'standalone':'project',name,remote};
  }
  const memoryLabel = res => res.scopeKind === 'standalone' ? word('无项目','No Project','無專案') : res.project;
  const request = async (action, conversation, params) => {
    try { return await deps.request({ ...params, action, conversation, ...(!conversation && ['read','toggle','edit','delete'].includes(action) ? {draft:params?.draft ?? memoryDraft()} : {}) }) || { ok: false }; }
    catch { return { ok: false }; }
  };
  async function goSettings(tab, destination = null) {
    closeMemory();
    if (!$(tid('settings-sidebar'))) deps.openSettings();
    const wait = async find => {
      for (let i = 0; i < 50 && !disposed; i++) {
        const node = find();
        if (node) return node;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    (await wait(() => $(tid('settings-nav-item-' + tab))))?.click();
    if (!destination) return;
    const target = await wait(() => { syncSetting(); return $('#ag-ws-memory-setting'); });
    if (target) {
      target.scrollIntoView({block:'center'});
      target.focus({preventScroll:true});
      target.dispatchEvent(new CustomEvent('ag-settings-target', {bubbles:true, composed:true}));
    }
  }
  function closeMemory() {
    if (!modal) return;
    if (modal.open) modal.close();
    modal.remove(); modal = null;
  }
  function showNoteBody(container, note) {
    let list;
    for (const raw of note.text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line === '# ' + note.title) { list = null; continue; }
      const bullet = /^[-*]\s+(.+)/.exec(line);
      if (bullet && !list) { list = el('ul'); container.append(list); }
      if (!bullet) list = null;
      const section = /^#{1,6}\s+(.+)/.exec(line);
      const node = el(bullet ? 'li' : section ? 'h4' : 'p');
      const content = bullet?.[1] || section?.[1] || line;
      for (const part of content.split(/(\*\*[^*]+\*\*)/)) {
        node.append(part.startsWith('**') && part.endsWith('**') ? el('strong','',part.slice(2,-2)) : document.createTextNode(part));
      }
      (list || container).append(node);
    }
  }
  async function showMemory(conversation) {
    closeMemory();
    const dialog = el('dialog','ag-ws-surface ag-ws-memory'); modal = dialog;
    const top = el('header','ag-ws-line'); top.append(heading(memoryTitle()),button('×', closeMemory));
    top.lastChild.setAttribute('aria-label', word('关闭','Close','關閉'));
    dialog.setAttribute('aria-label', memoryTitle());
    const body = el('div','ag-ws-memory-body'); dialog.append(top,body);
    document.body.append(dialog); dialog.showModal();
    dialog.addEventListener('close', () => { dialog.remove(); if (modal === dialog) modal = null; });
    dialog.addEventListener('click', e => { if(e.target === dialog) { const r = dialog.getBoundingClientRect(); if(e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeMemory(); } });
    let selected = '', busy = false;
    const scope = conversation, draft = scope ? null : memoryDraft();
    body.append(el('p','ag-ws-muted',word('正在读取项目记忆…','Loading project memory…','正在讀取專案記憶…')));
    async function change(action, params) {
      if (busy) return;
      busy = true;
      const next = await request(action,scope,{...params,draft}); busy = false;
      if (modal !== dialog) return;
      rowKey = ''; schedule();
      if (next.ok) render(next);
      else {
        let msg = $('.ag-ws-error', body);
        if (!msg) { msg = el('p','ag-ws-error'); msg.setAttribute('role','alert'); body.append(msg); }
        msg.textContent = fail(next.code);
      }
    }
    function render(data) {
      body.replaceChildren();
      if (!data.ok) {
        const empty = el('div');
        empty.append(el('p','ag-ws-muted',fail(data.code)),button(word('在设置中更改','Change in settings','在設定中更改'),()=>goSettings('General',true)));
        body.append(empty); return;
      }
      const list = el('aside','ag-ws-notes'), detail = el('article','ag-ws-detail'); body.append(list,detail);
      list.append(el('small','ag-ws-muted',memoryLabel(data)));
      const settings = button(word('在设置中更改','Change in settings','在設定中更改'), () => goSettings('General',true));
      if (!data.enabled) {
        list.append(el('p','ag-ws-muted',disabledCopy()),button(word('开启项目内记忆','Enable project memory','開啟專案內記憶'),()=>change('toggle',{enabled:true})),settings);
        return;
      }
      const dayOf = note => new Date(note.day ? note.day + 'T12:00:00' : note.at);
      const notes = [...(data.notes || [])].sort((a,b) => {
        const byDay = dayOf(b).setHours(0,0,0,0) - dayOf(a).setHours(0,0,0,0);
        return byDay || b.at - a.at || a.id.localeCompare(b.id);
      });
      const current = notes.find(n => n.id === selected) || notes[0];
      let groupDay = '';
      for (const note of notes) {
        const label = dayOf(note).toLocaleDateString(deps.language(), {year:'numeric', month:'long', day:'numeric'});
        if (groupDay !== label) { list.append(el('h4','ag-ws-note-day',label)); groupDay=label; }
        const link = button(note.title || note.text.split('\n')[0],()=>{selected = note.id; render(data);},'ag-ws-note');
        link.title = link.textContent;
        link.setAttribute('aria-pressed',String(note === current)); list.append(link);
      }
      list.append(el('div','ag-ws-spacer'),el('small','ag-ws-muted',word('自动记忆已开启','Automatic memory is on','自動記憶已開啟')),settings,
        button(word('关闭记忆','Turn off memory','關閉記憶'),()=>change('toggle',{enabled:false})));
      if(scope && scope===conversation)list.append(button(word('立即整理','Consolidate now','立即整理'),()=>change('consolidate')));
      if (!current) { detail.append(el('p','ag-ws-muted',word('还没有项目记忆。Agent 在对话中保存的项目经验会按日期出现在这里。','Project notes saved by the agent during chats will appear here by date.','尚無專案記憶。Agent 在對話中儲存的專案經驗會依日期顯示在這裡。'))); return; }
      const titleText = current.title || current.text.split('\n')[0];
      detail.append(heading(titleText));
      if(current.path) detail.append(el('code','ag-ws-note-path',current.path));
      const author=current.source === 'agent' ? word('由 Agent 保存','Saved by the agent','由 Agent 儲存') : word('来自聊天约定','Saved from chat','來自聊天約定');
      detail.append(el('small','ag-ws-muted',author+' · '+dayOf(current).toLocaleDateString(deps.language())));
      const actions=el('div','ag-ws-tabs'); detail.append(actions);
      actions.append(button(word('编辑','Edit','編輯'),()=>{
        const edit = el('textarea','ag-ws-edit'); edit.value=current.text; edit.maxLength=current.source==='agent' ? 32768 : 600;
        edit.setAttribute('aria-label',memoryTitle()); detail.replaceChildren(edit);
        detail.append(button(word('保存','Save','儲存'),()=>change('edit',{id:current.id,previous:current.text,text:edit.value})),button(word('取消','Cancel'),()=>render(data))); edit.focus();
      }),button(word('删除','Delete','刪除'),()=>{actions.replaceChildren(button(word('确认删除','Confirm deletion','確認刪除'),()=>change('delete',{id:current.id,previous:current.text})),button(word('取消','Cancel'),()=>render(data)));}));
      const content=el('div','ag-ws-note-body');showNoteBody(content,current);detail.append(content);
    }
    const data = await request('read',scope,{draft});
    if (modal === dialog) render(data);
  }
  function syncSetting() {
    const permissions = $('#agent-permissions'), card = permissions && ($('.agy-card',permissions) || permissions);
    if (!card) { row = null; rowKey = ''; return; }
    const id = deps.conversation();
    const draft = id ? null : memoryDraft();
    const key = JSON.stringify([id,draft,deps.language()]);
    if (row?.parentElement === card && rowKey === key) return;
    row?.remove(); const current = el('section','ag-ws-memory-setting'); row = current; rowKey = key;
    current.id = 'ag-ws-memory-setting'; current.tabIndex = -1;
    const copy=el('div'); copy.append(heading(memoryTitle()),el('p','ag-ws-muted',word('根据本地的聊天创建记忆，并使用这些记忆为今后在本地上的聊天提供个性化体验','Create memories from local chats and use them to personalize future chats in this project.','根據本機的聊天建立記憶，並使用這些記憶為今後在本機上的聊天提供個人化體驗')));
    const toggle=el('input','ag-ws-check'); toggle.type='checkbox'; toggle.setAttribute('role','switch'); toggle.setAttribute('aria-label',memoryTitle()); toggle.disabled=true;
    const msg=el('small','ag-ws-muted'); copy.append(msg);
    const controls=el('div','ag-ws-tabs');
    const manage=button(word('管理记忆','Manage memory','管理記憶'),()=>showMemory(id));
    manage.disabled=true; controls.append(manage,toggle);
    current.append(copy,controls); const custom=$('.ag-personal-instructions',card); if(custom) custom.after(current); else card.prepend(current);
    function apply(res) {
      if(row !== current) return;
      msg.textContent = res.ok ? memoryLabel(res) : fail(res.code); toggle.disabled = !res.ok; manage.disabled = !res.ok; toggle.checked=!!res.enabled;
    }
    request('read',id,{draft}).then(apply);
    toggle.addEventListener('change',async()=>{ toggle.disabled=true; const res=await request('toggle',id,{enabled:toggle.checked,draft}); apply(res); });
  }

  function schedule() {
    if (!disposed && !frame) frame = requestAnimationFrame(() => { frame = 0; syncSetting(); });
  }
  function mountEnvironment(event) {
    const { container, conversation, remote, close } = event.detail;
    if (remote) return;
    const link = button(memoryTitle(), () => { close(); showMemory(conversation); }, 'ag-ws-action ag-ws-env-row');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('width','16'); icon.setAttribute('height','16');
    icon.setAttribute('aria-hidden','true');
    icon.innerHTML = '<path d="M12 5c-1-4-7-3-7 1-3 1-3 6-1 7-2 4 2 7 5 6 1 4 3 2 3 0V5zm0 0c1-4 7-3 7 1 3 1 3 6 1 7 2 4-2 7-5 6-1 4-3 2-3 0" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    link.prepend(icon);
    const memoryRow = el('div','ag-ws-line');
    const toggle = el('input','ag-ws-check');
    toggle.type = 'checkbox';
    toggle.setAttribute('role','switch');
    toggle.setAttribute('aria-label',memoryTitle());
    toggle.disabled = true;
    const draft = conversation ? null : memoryDraft();
    function reflect(result) {
      toggle.checked = Boolean(result.enabled);
      toggle.disabled = !result.ok;
      toggle.title = result.ok ? memoryTitle() : fail(result.code);
    }
    toggle.addEventListener('change', async () => {
      toggle.disabled = true;
      reflect(await request('toggle',conversation,{enabled:toggle.checked,draft}));
      rowKey = '';
      schedule();
    });
    memoryRow.append(link,toggle);
    container.append(memoryRow);
    request('read',conversation,{draft}).then(reflect);
  }
  const watched = '#agent-permissions,[data-testid="project-selector-trigger"],[data-testid="location-selector-trigger"],[data-cascade-id]';
  const observer = new MutationObserver(records => {
    if (row?.isConnected || records.some(r => r.target.closest?.(watched) || [...r.addedNodes].some(n => n.matches?.(watched) || n.querySelector?.(watched)))) schedule();
  });
  document.addEventListener('ag-conversation-environment', mountEnvironment);
  observer.observe(document.body,{subtree:true, childList:true, attributes:true,attributeFilter:['aria-label','data-cascade-id']});
  const style = el('style');
  style.textContent = `.ag-ws-surface{box-sizing:border-box;color:var(--foreground,CanvasText);background:var(--background,Canvas);border:1px solid var(--border,#8884);font:inherit}
.ag-ws-line,.ag-ws-tabs{display:flex;align-items:center;gap:6px}.ag-ws-line{justify-content:space-between}
.ag-ws-heading{font-size:inherit;font-weight:600;line-height:1.45;margin:0}
.ag-ws-button,.ag-ws-action,.ag-ws-note{font:inherit;cursor:pointer;text-align:start;padding:4px 8px;border-radius:7px}
.ag-ws-check{appearance:none;display:inline-block;flex:none;width:36px;height:22px;border-radius:20px;cursor:pointer;background:var(--muted-foreground,#888);position:relative}.ag-ws-check::after{content:'';position:absolute;inset:3px auto auto 3px;width:16px;height:16px;border-radius:50%;background:white;transition:transform 150ms}.ag-ws-check:checked{background:#3278de}.ag-ws-check:checked::after{transform:translateX(14px)}.ag-ws-check:disabled{opacity:.45}
.ag-ws-memory{position:fixed;inset:0;margin:auto;padding:20px;border-radius:15px;width:min(920px,94vw);height:min(520px,84dvh);box-shadow:0 12px 45px #0003}.ag-ws-memory::backdrop{background:#0005}
.ag-ws-memory-body{display:grid;grid-template-columns:minmax(150px,33%) 1fr;gap:18px;height:calc(100% - 38px);padding-top:16px}.ag-ws-notes,.ag-ws-detail{overflow:auto;min-width:0}.ag-ws-notes{display:flex;flex-direction:column;align-items:stretch;gap:5px;border-right:1px solid var(--border,#8884);padding-right:12px}.ag-ws-spacer{flex:1}
.ag-ws-note{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ag-ws-copy{white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0}.ag-ws-edit{display:block;width:100%;min-height:120px;padding:8px;border:1px solid var(--border,#8885);border-radius:8px;color:inherit;background:transparent}.ag-ws-error{color:#c84942}
.ag-ws-memory-setting{display:flex;align-items:center;justify-content:space-between;gap:12px;isolation:isolate;position:relative;padding:14px 16px;border-bottom:1px solid var(--border,#8883);outline:none}.ag-ws-memory-setting p{font-size:13px;margin:3px 0}.ag-ws-memory-setting small{display:block}
.ag-ws-memory{width:min(1040px,94vw);height:min(640px,85dvh)}.ag-ws-memory-body{min-height:0;box-sizing:border-box;grid-template-columns:minmax(145px,32%) minmax(0,1fr)}
.ag-ws-note-day{margin:12px 6px 2px;font-size:12px;color:var(--muted-foreground,GrayText);font-weight:550}.ag-ws-notes .ag-ws-note{flex:none;padding:7px 9px;border:0;background:transparent;color:inherit}.ag-ws-note[aria-pressed=true],.ag-ws-note:hover{background:var(--secondary,#8882)}
.ag-ws-detail{display:flex;flex-direction:column;gap:8px}.ag-ws-detail h3{overflow-wrap:anywhere}.ag-ws-note-path{color:var(--muted-foreground,GrayText);font-size:12px;overflow-wrap:anywhere;user-select:text}.ag-ws-note-body{overflow:auto;overflow-wrap:anywhere;border:1px solid var(--border,#8884);border-radius:12px;padding:12px 14px;min-height:40px;line-height:1.55}.ag-ws-note-body :is(p,h4,ul){margin:.4em 0}.ag-ws-note-body ul{list-style:disc;padding-inline-start:20px}.ag-ws-edit{flex:1;box-sizing:border-box;resize:vertical}
@media(max-width:600px){.ag-ws-memory-body{grid-template-columns:1fr;grid-template-rows:minmax(110px,35%) 1fr}.ag-ws-notes{border-right:0;border-bottom:1px solid var(--border,#8884)}}
.ag-ws-muted{color:var(--muted-foreground,GrayText)}`;
  document.head.append(style);
  syncSetting();
  return {dispose() {
    disposed=true; cancelAnimationFrame(frame); observer.disconnect();
    document.removeEventListener('ag-conversation-environment',mountEnvironment);
    closeMemory(); row?.remove(); style.remove();
  }};
}
