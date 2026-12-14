(function () {
  'use strict';

  const els = {
    subtitle: document.getElementById('ag-sc-subtitle'),
    modePill: document.getElementById('ag-sc-mode-pill'),
    refreshBtn: document.getElementById('ag-sc-refresh-btn'),
    banner: document.getElementById('ag-sc-banner'),
    migrationBanner: document.getElementById('ag-sc-migration-banner'),
    ctxModel: document.getElementById('ag-sc-ctx-model'),
    ctxPct: document.getElementById('ag-sc-ctx-pct'),
    ctxRatio: document.getElementById('ag-sc-ctx-ratio'),
    ctxBar: document.getElementById('ag-sc-ctx-bar'),
    ctxLegend: document.getElementById('ag-sc-ctx-legend'),
    planTag: document.getElementById('ag-sc-plan-tag'),
    quotaRows: document.getElementById('ag-sc-quota-rows'),
    accCount: document.getElementById('ag-sc-acc-count'),
    accList: document.getElementById('ag-sc-acc-list'),
    versionTag: document.getElementById('ag-sc-version-tag'),
    dualDesc: document.getElementById('ag-sc-dual-desc'),
    toggleDualBtn: document.getElementById('ag-sc-toggle-dual'),
    proxyDesc: document.getElementById('ag-sc-proxy-desc'),
    toggleProxyBtn: document.getElementById('ag-sc-toggle-proxy'),
    proxyUrlInput: document.getElementById('ag-sc-proxy-url'),
    saveProxyBtn: document.getElementById('ag-sc-save-proxy'),
    ccDesc: document.getElementById('ag-sc-cc-desc'),
    toggleCcBtn: document.getElementById('ag-sc-toggle-cc'),
    ccLimitInput: document.getElementById('ag-sc-cc-limit'),
    saveCcBtn: document.getElementById('ag-sc-save-cc'),
    syncShortcutBtn: document.getElementById('ag-sc-sync-shortcut'),
    relaunchBtn: document.getElementById('ag-sc-relaunch-btn'),
    toast: document.getElementById('ag-sc-toast')
  };

  const DEFAULT_CC_OVERRIDE_SPEC = 'dynamic';
  let latestSnapshot = null;
  let toastTimer = null;
  let activeI18n = {};
  let activeLang = 'zh-CN';

  function st(key, vars = null, fallback = '') {
    let text = Object.prototype.hasOwnProperty.call(activeI18n, key) ? activeI18n[key] : (fallback || key);
    if (vars && typeof vars === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return String(text);
  }

  function applyStaticSidecarI18n(snap) {
    if (snap && snap.i18n && typeof snap.i18n === 'object') {
      activeI18n = snap.i18n;
    }
    if (snap && snap.panelLanguage) {
      activeLang = String(snap.panelLanguage);
      document.documentElement.lang = activeLang;
      document.documentElement.dir = snap.isRtl ? 'rtl' : 'ltr';
    }
    for (const node of document.querySelectorAll('[data-i18n]')) {
      const k = node.getAttribute('data-i18n');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.textContent = st(k);
    }
    for (const node of document.querySelectorAll('[data-i18n-title]')) {
      const k = node.getAttribute('data-i18n-title');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.setAttribute('title', st(k));
    }
    for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
      const k = node.getAttribute('data-i18n-placeholder');
      if (k && Object.prototype.hasOwnProperty.call(activeI18n, k)) node.setAttribute('placeholder', st(k));
    }
  }

  function getSidecarToken() {
    try {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.token === 'string' && injected.token) return injected.token;
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('token') || '';
    } catch {
      return '';
    }
  }

  function getConversationId() {
    try {
      if (window.sidecar && typeof window.sidecar.conversationId === 'string' && window.sidecar.conversationId) {
        return window.sidecar.conversationId;
      }
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      if (injected && typeof injected.conversationId === 'string' && injected.conversationId) {
        return injected.conversationId;
      }
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : (window.location.search || '');
      const normalized = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
      const params = new URLSearchParams(normalized);
      return params.get('conversationId') || '';
    } catch {
      return '';
    }
  }

  async function apiPost(path, body) {
    const token = getSidecarToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-sidecar-token'] = token;
    const fetchFn = (window.sidecar && typeof window.sidecar.fetch === 'function')
      ? window.sidecar.fetch
      : fetch;
    const res = await fetchFn(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    let data = null;
    try { data = await res.json(); } catch { }
    if (!res.ok) {
      return { ok: false, error: (data && data.error) || `HTTP ${res.status}` };
    }
    return data || { ok: false, error: st('common.emptyResponse', null, 'Empty response') };
  }

  function bindActionButton(btn, fn) {
    if (!btn) return;
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await fn();
      } catch (err) {
        showToast(st('sidecar.opFailed', { err: err?.message || err }, `Error: ${err?.message || err}`));
      } finally {
        btn.disabled = false;
      }
    };
  }

  const modelPanel = document.getElementById('cv-model-panel');
  if (modelPanel) {
    const field = name => document.getElementById('cv-' + name);
    const list = field('providers');
    const controls = field('controls');
    const message = field('feedback');
    const protocols = {responses:'OpenAI Responses',chat:'OpenAI Chat Completions',claude:'Anthropic Messages'};
    let loaded = false;
    function node(parent, tag, text = '', cls = '') {
      const el = document.createElement(tag);
      el.textContent = text;
      el.className = cls;
      parent.append(el);
      return el;
    }
    function action(parent, label, run) {
      const btn = node(parent,'button',label,'ag-sc-btn');
      btn.type = 'button';
      btn.onclick = run;
      return btn;
    }
    function input(parent, key, label, value, kind='text', choices) {
      const group = node(parent,'label',label,kind==='checkbox'?'cv-check':'cv-field');
      const el = node(group, choices?'select':'input','','ag-sc-input');
      el.name = key;
      if (choices) {
        for (const [id,title] of Object.entries(choices)) node(el,'option',title).value = id;
      } else el.type = kind;
      if (kind==='checkbox') el.checked = Boolean(value);
      else el.value = value ?? '';
      if (kind==='number') el.min = '1';
      if (kind==='password') el.autocomplete = 'new-password';
      return el;
    }
    const brands = [
      ['openai', /^(?:chatgpt|gpt|o[134]|codex|openai)(?:[-_.:\d]|$)/],
      ['claude', /^claude/], ['deepseek', /^deepseek/], ['gemini', /^gemini/],
      ['qwen', /^qwen/], ['grok', /^grok/], ['kimi', /^(kimi|moonshot)/],
      ['minimax', /^minimax/], ['zhipu', /^(glm|chatglm)/],
      ['mistral', /^(mistral|mixtral|codestral|devstral)/], ['meta', /^(meta-)?llama/]
    ];
    function modelLogo(parent,id) {
      const name=(id||'').trim().toLowerCase().split('/').pop();
      const brand=brands.find(([,pattern])=>pattern.test(name))?.[0];
      const old=parent.querySelector('.cv-logo');
      if(old?.dataset.brand===brand)return;
      old?.remove();
      if(!brand)return;
      const ns='http://www.w3.org/2000/svg';
      const svg=document.createElementNS(ns,'svg');
      svg.setAttribute('class','cv-logo');
      svg.setAttribute('aria-hidden','true');
      svg.dataset.brand=brand;
      const use=document.createElementNS(ns,'use');
      use.setAttribute('href','#cv-logo-'+brand);
      svg.append(use);
      parent.append(svg);
    }
    let presets=[], custom, prices={};
    const removed=new Map();
    const deepBases=()=>presets.find(p=>p.preset==='deepseek')?.bases||{};
    const officialDeep=url=>Object.values(deepBases()).includes(url);
    const longGPT=id=>/^(?:openai\/)?gpt-(?:5\.[6-9]|6)(?:[.-]|$)/i.test(id) && !/image/i.test(id);
    const labels={none:'关闭',minimal:'最小',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最大'};
    function addProvider(p = {}, preset) {
      const card = node(preset?list:custom,'details','','cv-provider');
      const title = node(card,'summary',p.name||preset?.name||p.id||'新提供商');
      card.open = !preset && !p.id;
      card.dataset.destination = JSON.stringify([p.protocol,p.baseUrl]);
      if(preset) card.dataset.preset=preset.preset;
      if(p.deepseek)card.dataset.deepseek='1';
      if(p.id) card.dataset.saved='1';
      const fields = node(card,'div','','cv-fields');
      const id = input(fields,'id','提供商 ID',p.id|| (preset?'official_'+preset.preset:'custom_'+crypto.randomUUID().slice(0,8)));
      id.readOnly=!!p.id;

      const name = input(fields,'name','提供商名称',p.name||preset?.name||p.id);
      name.oninput=()=>{title.textContent=name.value.trim()||id.value;};
      const choices = preset?.preset==='openai'?{responses:'Responses',chat:'Chat Completions'}:
        preset?.preset==='deepseek'?protocols:preset?{[preset.protocol]:protocols[preset.protocol]}:protocols;
      const protocol = input(fields,'protocol','协议',p.protocol||preset?.protocol||'responses','text',choices);
      const base = input(fields,'baseUrl','API 基础地址',p.baseUrl||preset?.baseUrl,'url');
      base.placeholder = 'https://example.com/v1';
      const key = input(fields,'apiKey','API Key','', 'password');
      key.placeholder = p.id?'留空沿用原密钥':'请输入密钥';
      input(fields,'enabled','启用提供商',p.enabled!==false,'checkbox');
      const lan = input(fields,'allowLanHttp','允许局域网 HTTP 明文传输',p.allowLanHttp,'checkbox');
      const endpoint=node(fields,'div','','ag-sc-row-desc cv-endpoint');
      if(preset?.preset==='openai')node(fields,'div','部分模型仅在 Responses 下支持工具调用。','ag-sc-row-desc');
      const actions=node(card,'div','','cv-actions');
      const hint=node(card,'div','','ag-sc-row-desc');
      const choicesList=document.createElement('div');
      choicesList.className='cv-choice';
      choicesList.setAttribute('aria-label','检测到的模型');
      const models = node(card,'div','','cv-models');
      let detection=0;
      function closeChoices(){
        detection++;
        choicesList.remove();
        choicesList.replaceChildren();
        hint.textContent='';
      }
      card.addEventListener('toggle',()=>{if(!card.open)closeChoices();});
      function showChoices(entries) {
        choicesList.replaceChildren();
        const toolbar=node(choicesList,'div','','cv-actions');
        const results=node(choicesList,'div','','cv-results');
        const count=node(choicesList,'div','','ag-sc-row-desc');
        const rowsFor=id=>[...models.children].filter(row=>row.querySelector('[name=id]').value.trim()===id);
        const items=entries.map(({model})=>{
          const id=model.id;
          const label=node(results,'label','','cv-check');
          const box=node(label,'input');
          box.type='checkbox';
          box.checked=rowsFor(id).length>0;
          modelLogo(label,id);
          node(label,'span',id);
          return {box,model};
        });
        function update(){
          for(const {box,model} of items){
            const rows=rowsFor(model.id);
            if(!box.checked)rows.forEach(removeModel);
            else if(!rows.length){
              const restore=[...removed.values()].filter(x=>x.owner===models&&x.id===model.id);
              if(restore.length)for(const x of restore)x.undo();
              else addModel({...model,enabled:true});
            }
          }
          count.textContent='共 '+items.length+' 个，已选 '+items.filter(x=>x.box.checked).length+' 个';
        }
        for(const [title,value] of [['全选',true],['取消全选',false]])action(toolbar,title,()=>{
          for(const {box} of items)box.checked=value;
          update();
        });
        action(toolbar,'完成',closeChoices);
        results.onchange=update;
        update();
        card.insertBefore(choicesList,models);
        update();
      }
      action(actions,'自动检测',async e=>{
        const btn=e.currentTarget;
        btn.disabled=true;
        closeChoices();
        const request=detection;
        hint.textContent='正在读取模型目录…';
        try {
          const provider={...read(fields),preset:preset?.preset};
          const result=await apiPost('/api/custom-models',{detect:provider});
          if(request!==detection)return;
          if(!result.ok)throw Error(result.error);
          if(JSON.stringify(provider)!==JSON.stringify({...read(fields),preset:preset?.preset}))throw Error('配置已变化，请重新检测');
          const entries=result.entries;
          showChoices(entries);
          hint.textContent='勾选添加，取消勾选移除。点击「保存配置」后生效。';
        }catch(err){if(request===detection)hint.textContent=err.message||'检测失败';}
        finally{btn.disabled=false;}
      });
      if(preset)action(actions,'恢复预设',()=>{
        base.value=preset.baseUrl;
        protocol.value=preset.protocol;
        resetDestination();
        for(const m of preset.models){
          const row=[...models.children].find(el=>el.dataset.originalId===m.id);
          const current=row||[...models.children].find(el=>el.querySelector('[name=id]').value.trim()===m.id);
          if(!current)continue;
          const prior=current?read(current):{};
          current?.remove();
          addModel({...m,pricing:customRates(current,prior),
            slot:current.dataset.slot!=null?Number(current.dataset.slot):undefined,
            enabled:prior.enabled??false,roles:['orchestrator','executor'].filter(k=>prior[k])});
        }
        hint.textContent='已恢复官方地址与模型规格，保留启用状态和额外模型。';
      });
      function refresh() {
        if (!/^http:\/\//i.test(base.value)) lan.checked = false;
        const url=base.value.trim().replace(/\/+$/,'');
        const path={responses:'responses',chat:'chat/completions',claude:url===deepBases().claude?'v1/messages':'messages'};
        endpoint.textContent=url+'/'+path[protocol.value];
        const changed = !(officialDeep(p.baseUrl)&&officialDeep(base.value)) && (p.baseUrl!==base.value.trim() || (p.protocol!==protocol.value && !(preset?.preset==='openai' && base.value===preset.baseUrl)));
        key.placeholder = changed?'新地址或协议需填写密钥':'留空沿用原密钥';
        lan.parentElement.hidden = !base.value.startsWith('http://');
        for (const el of models.querySelectorAll('[data-protocol]')) {
          el.hidden = !el.dataset.protocol.split(' ').includes(protocol.value);
        }
      }
      function resetDestination(keepKey=false) {
        closeChoices();
        if (key.value && !keepKey && !(preset?.preset==='openai' && base.value===preset.baseUrl && document.activeElement===protocol)) {
          key.value = '';
          message.textContent = '目标已变更，请重新输入密钥';
        }
        lan.checked = false;
        refresh();
      }
      protocol.onchange = ()=>{
        const deep=officialDeep(base.value);
        if(deep)base.value=deepBases()[protocol.value];
        resetDestination(deep);
      };
      base.oninput = ()=>resetDestination();
      key.oninput=closeChoices;
      function removeModel(row){
        const modelId=row.querySelector('[name=id]').value.trim();
        const undo=action(card,'撤销移除 '+(modelId||'草稿'),()=>{
          removed.delete(row);
          models.append(row);
          undo.remove();
          refresh();
        });
        removed.set(row,{owner:models,id:modelId,undo:()=>undo.click(),
          record:row.dataset.slot==null?null:{provider:p.id,id:row.dataset.originalId,slot:Number(row.dataset.slot)}});
        undo.addEventListener('click',e=>{if(e.isTrusted)closeChoices();});
        row.remove();
      }
      function customRates(row,data){
        const entries=Object.entries(data).filter(([k])=>k.startsWith('price_'));
        for(const [k] of entries)delete data[k];
        if(row.querySelector('.cv-pricing').dataset.custom)
          return Object.fromEntries(entries.map(([k,v])=>[k.slice(6),v]));
      }
      function addModel(m={},open=false) {
        const row = node(models,'details','','cv-fields');
        row.open=open||!m.id;
        const summary=node(row,'summary');
        const logo=node(summary,'span');
        const caption=node(summary,'span',m.label||m.upstreamId||m.id||'新增模型');
        modelLogo(logo,m.upstreamId||m.id);
        row.oninput=e=>{
          caption.textContent=row.querySelector('[name=label]').value||modelId.value||'新增模型';
          if(e.target===modelId){
            modelLogo(logo,modelId.value);
            closeChoices();
          }
        };
        if(m.slot!=null) row.dataset.slot = m.slot;
        if(m.slot!=null)row.dataset.originalId=m.id;
        const modelId=input(row,'id','模型 ID',m.upstreamId||m.id);
        input(row,'label','显示名称',m.label);
        const context=input(row,'context','上下文长度',m.context,'number');
        context.placeholder='128000';
        const mode=input(row,'','GPT 上下文模式','','text',{'272000':'272K（默认）','1050000':'1.05M（长上下文）',custom:'自定义'});
        const warning=node(row,'div','超过 272K 可能按双倍价格计费，请确认节点支持长上下文。','ag-sc-row-desc');
        function syncContext(){
          const gpt=longGPT(modelId.value.trim());
          mode.parentElement.hidden=warning.hidden=!gpt;
          if(gpt&&!context.value)context.value='272000';
          mode.value=['272000','1050000'].includes(context.value)?context.value:'custom';
        }
        mode.onchange=()=>{
          if(mode.value==='custom')context.focus();
          else context.value=mode.value;
        };
        context.onchange=syncContext;
        modelId.oninput=syncContext;
        syncContext();
        input(row,'output','最大输出',m.output,'number').placeholder = '8192';

        const options={'':'服务商默认',...labels};
        if(m.effort && !Object.hasOwn(options,m.effort))options[m.effort]=m.effort;
        input(row,'effort','默认思考等级',m.effort,'text',options);
        node(row,'div','原生菜单可选等级（勾选至少两项，含默认等级）');
        const levels=node(row,'div','','cv-flags');
        for(const [id,label] of Object.entries(labels))
          input(levels,'level_'+id,label,m.levels?.includes(id),'checkbox');
        const pricing=node(row,'details','','cv-pricing');
        const priceTitle=node(pricing,'summary');
        function priceFields(override){
          const id=modelId.value.trim().toLowerCase().split('/').pop();
          const defaults=Object.hasOwn(prices,id)?prices[id]:null;
          const values=override||defaults||{};
          pricing.replaceChildren(priceTitle);
          function mark(custom){
            pricing.dataset.custom=custom?'1':'';
            priceTitle.textContent='API 价格 · '+(custom?'自定义':defaults?'参考价':'未定价');
          }
          mark(!!override);
          node(pricing,'div','美元 / 百万 Token · 采用当前费率重估历史。缓存单价留空按输入价。','ag-sc-row-desc');
          const fields=node(pricing,'div','','cv-fields');
          for(const [k,title] of Object.entries({input:'输入',output:'输出',cache:'缓存读取',write:'缓存写入',threshold:'输入阈值（含缓存，留空关闭）',inputFactor:'超过阈值的输入倍率',outputFactor:'超过阈值的输出倍率',peakFactor:'指定时段倍率'})){
            const el=input(fields,'price_'+k,title,values[k],'number');
            el.min='0';el.step=k==='threshold'?'1':'any';
            if(k.endsWith('Factor'))el.placeholder='1';
          }
          input(fields,'price_scope','长上下文计费范围',values.scope||'whole','text',{whole:'整笔请求',excess:'仅超出输入（按比例分摊）'});
          input(fields,'price_windows','计价时段 UTC，逗号分隔',values.windows).placeholder='01:00-04:00,06:00-10:00';
          input(fields,'price_workdays','限周一至周五，排除中国假期（2026–2027）',values.workdays,'checkbox');
          if(defaults?.windows)node(pricing,'div','DeepSeek 默认高峰为北京时间 09:00–12:00、14:00–18:00。','ag-sc-row-desc');
          fields.oninput=()=>mark(true);
          action(pricing,'恢复参考价',()=>priceFields());
        }
        priceFields(m.pricing);
        modelId.addEventListener('change',()=>{if(!pricing.dataset.custom)priceFields();});
        input(row,'tools','允许工具调用',m.tools!==false,'checkbox');
        const budget=input(row,'budget','思考预算',m.budget,'number');
        budget.parentElement.dataset.protocol='claude';
        if(modelId.value==='claude-opus-4-5-20251101'){
          const choices=node(row,'datalist');
          choices.id='budget-'+crypto.randomUUID();
          for(const n of [5000,13000,18000])node(choices,'option').value=n;
          budget.setAttribute('list',choices.id);
        }
        const thinking=input(row,'thinking','DeepSeek 深度思考',m.thinking==null?'':String(m.thinking),'text',{'':'默认',true:'开启',false:'关闭'});
        function updateThinking(){
          thinking.parentElement.hidden=!(p.deepseek||preset?.preset==='deepseek'||/deepseek/i.test(modelId.value));
        }
        modelId.addEventListener('input',updateThinking);
        updateThinking();
        input(row,'codex','Codex 兼容模式',m.codex,'checkbox').parentElement.dataset.protocol='responses';
        const flags = node(row,'div','','cv-flags');
        input(flags,'enabled','启用',m.enabled!==false,'checkbox');
        input(flags,'vision','图片',m.vision,'checkbox');
        input(flags,'orchestrator','编排器',m.roles?.includes('orchestrator'),'checkbox');
        input(flags,'executor','执行器',m.roles?.includes('executor'),'checkbox');
        action(row,'移除模型',()=>{closeChoices();removeModel(row);});
        refresh();
      }
      for(const m of p.models||[])addModel(m);
      refresh();
      action(card,'＋ 手动添加模型',()=>{closeChoices();addModel();});
      if(!p.id&&!preset)action(card,'移除草稿',()=>card.remove());
      refresh();
    }
    function render(config){
      removed.clear();
      field('model-enabled').checked = config.enabled;
      list.replaceChildren();
      for(const preset of presets)addProvider(config.providers.find(x=>x.preset===preset.preset)||{},preset);
      custom=node(list,'details','','cv-provider');
      node(custom,'summary','自定义提供商');
      for(const p of config.providers.filter(x=>!x.preset))addProvider(p);
      action(custom,'＋ 添加自定义提供商',()=>addProvider());
      controls.disabled = false;
    }
    function read(container){
      const out={};
      for(const el of container.querySelectorAll('input,select')){
        if(!el.name||el.parentElement.hidden)continue;
        if(el.type==='checkbox')out[el.name]=el.checked;
        else if(el.value.trim())out[el.name]=el.type==='number'?Number(el.value):el.value.trim();
        if(!el.validity.valid)throw Error('请检查地址和数字范围');
      }
      return out;
    }
    modelPanel.ontoggle=async()=>{
      if(!modelPanel.open || loaded)return;
      loaded=true;
      try{
        const result=await apiPost('/api/custom-models',{});
        if(!result.config)throw Error();
        prices=result.prices||prices;
        presets=result.presets||presets;
        render(result.config);
        message.textContent='';
      }catch{loaded=false;message.textContent='读取失败，请检查配置后重新展开';}
    };

    modelPanel.open=true;
    action(controls,'保存配置',async()=>{
      if(controls.disabled)return;
      try {
        const providers=Array.from(list.querySelectorAll('[data-destination]'),card=>{
          const p=read(card.querySelector('.cv-fields'));
          if(card.dataset.deepseek)p.deepseek=true;
          if(card.dataset.preset)p.preset=card.dataset.preset;
          if(card.dataset.preset&&!card.dataset.saved&&!p.apiKey&&!card.querySelector('.cv-models [name=enabled]:checked'))return null;
          if (!p.id || !p.baseUrl) throw Error('请填写提供商 ID 和地址');
          if (!/^[a-zA-Z0-9_-]{1,64}$/.test(p.id)) throw Error('提供商 ID 仅允许 1–64 个字母、数字、下划线或连字符');
          const sameOfficial = (officialDeep(p.baseUrl)&&officialDeep(JSON.parse(card.dataset.destination)[1])) || p.preset==='openai' && p.baseUrl==='https://api.openai.com/v1' && JSON.parse(card.dataset.destination)[1]===p.baseUrl;
          if (!sameOfficial && card.dataset.destination !== JSON.stringify([p.protocol,p.baseUrl]) && !p.apiKey)
            throw Error(p.id+' 需要填写密钥');
          p.models=Array.from(card.querySelector('.cv-models').children,row=>{
            const m=read(row);
            const pricing=customRates(row,m);
            if(pricing)m.pricing=pricing;
            if(row.dataset.slot==null&&!m.enabled&&card.dataset.preset)return null;
            if(!m.id)throw Error(p.id+' 缺少模型 ID');
            if(row.dataset.originalId && row.dataset.originalId!==m.id){
              m.upstreamId=m.id;
              m.id=row.dataset.originalId;
            }
            if(row.dataset.slot!=null)m.slot=Number(row.dataset.slot);
            m.levels=Object.keys(labels).filter(k=>m['level_'+k]);
            for(const k of Object.keys(m))if(k.startsWith('level_'))delete m[k];
            if(m.levels.length===1)throw Error('请选择至少两个可选等级，或全部取消以使用固定等级');
            m.roles=['orchestrator','executor'].filter(role=>m[role]);
            delete m.orchestrator;
            delete m.executor;
            if(m.thinking!=null)m.thinking=m.thinking==='true';
            return m;
          }).filter(Boolean);
          if(!p.models.length&&!p.preset&&!card.dataset.saved)throw Error('请至少启用一个模型');
          return p;
        }).filter(Boolean);
        controls.disabled=true;
        const result=await apiPost('/api/custom-models',{save:{removed:[...removed.values()].map(x=>x.record).filter(Boolean),enabled:field('model-enabled').checked,providers}});
        if(!result.ok)throw Error(result.error);
        prices=result.prices||prices;
        presets=result.presets||presets;
        render(result.config);
        message.textContent = !result.modelsEnabled ? '已保存，自定义模型已停用'
          : result.connected ? '已保存，目录已连接，生成链路需单独验证'
          : '已保存，尚未连接语言服务，请检查代理后重试';
      }catch(err){message.textContent=err.message || '保存失败';}
      finally{controls.disabled=false;}
    });
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = String(msg || '');
    els.toast.hidden = !msg;
    if (toastTimer) clearTimeout(toastTimer);
    if (msg) {
      toastTimer = setTimeout(() => { els.toast.hidden = true; }, 4500);
    }
  }

  function fmtNum(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return '--';
    if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function maskEmail(email) {
    const s = String(email || '');
    const at = s.indexOf('@');
    if (at <= 2) return s || st('sidecar.notSignedIn', null, 'Not signed in');
    return `${s.slice(0, 2)}***${s.slice(at)}`;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function renderContext(scan) {
    const latest = scan?.latest || scan || {};
    const used = Number(
      latest?.used ?? latest?.actual ?? latest?.inp ?? latest?.input
      ?? latest?.contextTokens ?? latest?.usedTokens ?? latest?.totalTokens ?? 0
    );
    const limit = Number(
      latest?.budget ?? latest?.cap ?? latest?.contextLimit
      ?? latest?.serviceLimit ?? latest?.maxTokens ?? latest?.windowLimit ?? 0
    );
    const pctRaw = Number(latest?.percent);
    const pct = limit > 0
      ? Math.min(100, Math.max(0, Number.isFinite(pctRaw) ? pctRaw : (used / limit) * 100))
      : 0;
    els.ctxModel.textContent = latest?.modelLabel || latest?.model || st('sidecar.waitingSession', null, 'Waiting for active session');
    els.ctxPct.textContent = limit > 0 ? `${pct.toFixed(1)}%` : '--%';
    els.ctxRatio.textContent = limit > 0 ? `${fmtNum(used)} / ${fmtNum(limit)}` : '-- / --';

    clearChildren(els.ctxBar);
    clearChildren(els.ctxLegend);

    const sessionTotal = scan?.session?.total || null;
    const sessionGroups = scan?.session?.groups || null;
    const groupEst = (g) => {
      if (!g || typeof g !== 'object') return 0;
      const low = Number(g.low);
      const high = Number(g.high);
      if (Number.isFinite(low) && Number.isFinite(high) && (low > 0 || high > 0)) {
        return Math.round((low + high) / 2);
      }
      return Number(g.tokens || g.high || g.low || 0) || 0;
    };
    const rawSegs = [];
    if (sessionTotal && typeof sessionTotal === 'object') {
      const msgVal = Number(sessionTotal.user || 0) + Number(sessionTotal.assistant || 0);
      const sysToolVal = Number(sessionTotal.tools || sessionTotal.toolOutput || 0);
      const mcpVal = Number(sessionTotal.mcp || 0);
      const sysPromptVal = Number(sessionTotal.system || sessionTotal.systemPrompt || 0);
      if (msgVal > 0) rawSegs.push({ label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#3b82f6' });
      if (sysToolVal > 0) rawSegs.push({ label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#f97316' });
      if (mcpVal > 0) rawSegs.push({ label: 'MCP', val: mcpVal, color: '#14b8a6' });
      if (sysPromptVal > 0) rawSegs.push({ label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#eab308' });
    }
    if (rawSegs.length === 0 && sessionGroups && typeof sessionGroups === 'object') {
      const msgVal = groupEst(sessionGroups.user) + groupEst(sessionGroups.assistant) + groupEst(sessionGroups.thinking);
      const sysToolVal = groupEst(sessionGroups.tools);
      const defVal = groupEst(sessionGroups.definitions);
      const sysPromptVal = groupEst(sessionGroups.system);
      if (msgVal > 0) rawSegs.push({ label: st('sidecar.segMessages', null, 'Messages'), val: msgVal, color: '#3b82f6' });
      if (sysToolVal > 0) rawSegs.push({ label: st('sidecar.segTools', null, 'Tools'), val: sysToolVal, color: '#f97316' });
      if (defVal > 0) rawSegs.push({ label: 'MCP', val: defVal, color: '#14b8a6' });
      if (sysPromptVal > 0) rawSegs.push({ label: st('sidecar.segSystem', null, 'System prompt'), val: sysPromptVal, color: '#eab308' });
    }
    const segments = rawSegs.length > 0
      ? rawSegs
      : (used > 0 ? [{ label: st('sidecar.segUsed', null, 'Used'), val: used, color: '#3b82f6' }] : []);
    const segSum = segments.reduce((acc, s) => acc + s.val, 0);
    const denom = limit > 0 ? Math.max(limit, segSum) : Math.max(1, segSum);
    for (const seg of segments) {
      const div = document.createElement('div');
      div.className = 'ag-sc-bar-seg';
      div.style.width = `${Math.min(100, (seg.val / denom) * 100)}%`;
      div.style.background = seg.color;
      els.ctxBar.appendChild(div);

      const item = document.createElement('span');
      item.className = 'ag-sc-legend-item';
      const dot = document.createElement('span');
      dot.className = 'ag-sc-dot';
      dot.style.background = seg.color;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(`${seg.label} ${fmtNum(seg.val)}`));
      els.ctxLegend.appendChild(item);
    }
  }

  function renderQuota(quota) {
    clearChildren(els.quotaRows);
    const view = quota?.snapshot || quota || {};
    const planLabel = view?.planTierName || quota?.planTierSummary?.label || quota?.planName || quota?.planStatus?.tier || st('sidecar.unknownPlan', null, 'Unknown plan');
    els.planTag.textContent = String(planLabel);
    const pools = Array.isArray(view?.pools) && view.pools.length
      ? view.pools
      : (Array.isArray(quota?.pools) ? quota.pools : []);

    const flatRows = [];
    for (const pool of pools) {
      if (!pool) continue;
      const poolTitle = pool.title || pool.label || pool.key || st('sidecar.quotaPool', null, 'Quota pool');
      if (Array.isArray(pool.buckets) && pool.buckets.length > 0) {
        for (const b of pool.buckets) {
          if (!b) continue;
          const winTag = b.windowShort || (b.windowKey === '5h' ? '5H' : (b.windowKey === 'weekly' ? '7D' : (b.windowKey || '')));
          const pctRaw = b.remainingPercent ?? (Number.isFinite(Number(b.remainingFraction)) ? Number(b.remainingFraction) * 100 : null);
          flatRows.push({
            label: winTag ? `${poolTitle} · ${winTag}` : poolTitle,
            pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
            resetText: b.resetText || ''
          });
        }
      } else {
        const pctRaw = pool.remainingPercent ?? pool.remainingPct ?? (Number.isFinite(Number(pool.remainingFraction)) ? Number(pool.remainingFraction) * 100 : null);
        flatRows.push({
          label: poolTitle,
          pct: pctRaw !== null && Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : null,
          resetText: pool.resetText || ''
        });
      }
    }

    if (flatRows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = quota?.error ? String(quota.error) : st('sidecar.waitingQuota', null, 'Waiting for quota snapshot');
      els.quotaRows.appendChild(empty);
      return;
    }
    for (const item of flatRows.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = 'ag-sc-quota-item';
      const head = document.createElement('div');
      head.className = 'ag-sc-quota-head';
      const left = document.createElement('span');
      left.textContent = item.label;
      const right = document.createElement('span');
      right.className = 'ag-sc-mono';
      right.textContent = `${item.pct !== null ? `${item.pct.toFixed(0)}%` : '--'}${item.resetText ? ` · ${item.resetText}` : ''}`;
      head.appendChild(left);
      head.appendChild(right);
      const bar = document.createElement('div');
      bar.className = 'ag-sc-bar';
      const seg = document.createElement('div');
      seg.className = 'ag-sc-bar-seg';
      const color = item.pct === null ? '#64748b' : (item.pct <= 10 ? '#ef4444' : (item.pct <= 30 ? '#f59e0b' : '#10b981'));
      seg.style.width = `${item.pct ?? 0}%`;
      seg.style.background = color;
      bar.appendChild(seg);
      row.appendChild(head);
      row.appendChild(bar);
      els.quotaRows.appendChild(row);
    }
  }

  function renderAccounts(accountsRes) {
    clearChildren(els.accList);
    const list = Array.isArray(accountsRes?.accounts)
      ? accountsRes.accounts
      : (Array.isArray(accountsRes?.data?.accounts) ? accountsRes.data.accounts : []);
    const activeEmail = accountsRes?.activeAccountEmail || accountsRes?.data?.activeAccountEmail || '';
    els.accCount.textContent = st('sidecar.accCount', { n: list.length }, `${list.length}`);
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-sc-muted';
      empty.textContent = st('sidecar.noAccounts', null, 'No registered accounts detected');
      els.accList.appendChild(empty);
      return;
    }
    for (const acc of list.slice(0, 8)) {
      const email = acc.email || '';
      const isActive = Boolean(activeEmail && email.toLowerCase() === activeEmail.toLowerCase());
      const item = document.createElement('div');
      item.className = `ag-sc-acc-item${isActive ? ' active' : ''}`;
      const info = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'ag-sc-row-title';
      titleEl.textContent = `${maskEmail(email)}${isActive ? ` · ${st('sidecar.current', null, 'Current')}` : ''}`;
      const descEl = document.createElement('div');
      descEl.className = 'ag-sc-row-desc';
      descEl.textContent = String(acc.planLabel || acc.tier || st('sidecar.authorized', null, 'Authorized'));
      info.appendChild(titleEl);
      info.appendChild(descEl);
      item.appendChild(info);
      if (!isActive) {
        const btn = document.createElement('button');
        btn.className = 'ag-sc-btn ag-sc-btn-ghost';
        btn.textContent = st('sidecar.switch', null, 'Switch');
        bindActionButton(btn, async () => {
          const out = await apiPost('/api/invoke', { route: '/accounts-action', body: { action: 'switch', email } });
          showToast(out?.ok ? st('sidecar.switchingTo', { email: maskEmail(email) }, maskEmail(email)) : st('sidecar.opFailed', { err: out?.error || '' }));
          await refreshSnapshot(true);
        });
        item.appendChild(btn);
      }
      els.accList.appendChild(item);
    }
  }

  function renderControls(snap) {
    const bridge = snap?.nativeBridgeState || {};
    const isDual = bridge.mountMode !== 'sidecar-only';
    const cdpOk = Boolean(bridge.cdpConnected);
    const winCnt = Number(bridge.injectedWindowCount || 0);

    els.versionTag.textContent = `v${snap?.version || '--'}`;
    els.modePill.className = `ag-sc-pill ${isDual ? (cdpOk ? 'ok' : 'warn') : 'ok'}`;
    els.modePill.textContent = isDual
      ? (cdpOk ? st('sidecar.hostMounted', { n: winCnt }, `Mounted · ${winCnt}`) : st('sidecar.pendingRestart', null, 'Restart required'))
      : st('sidecar.sidebarOnly', null, 'Sidebar only');
    els.subtitle.textContent = st('sidecar.subtitle', null, 'Context & quota monitor');

    els.toggleDualBtn.textContent = isDual ? st('sidecar.switchSidebarOnly', null, 'Sidebar only') : st('sidecar.enableHostUi', null, 'Enable main window UI');
    els.dualDesc.textContent = isDual
      ? (cdpOk
        ? st('sidecar.hostMountedDesc', { n: winCnt })
        : st('sidecar.shortcutReadyDesc'))
      : st('sidecar.sidebarOnlyDesc');

    if (isDual && !cdpOk) {
      els.banner.hidden = false;
      clearChildren(els.banner);
      const bannerTxt = document.createElement('span');
      bannerTxt.textContent = st('sidecar.noDebugBanner');
      els.banner.appendChild(bannerTxt);
      const quickBtn = document.createElement('button');
      quickBtn.className = 'ag-sc-btn ag-sc-btn-primary';
      quickBtn.textContent = st('sidecar.relaunch');
      bindActionButton(quickBtn, async () => {
        showToast(st('sidecar.relaunching'));
        const res = await apiPost('/api/relaunch', { cdpEnabled: true });
        showToast(res?.ok ? st('sidecar.relaunchTriggered') : st('sidecar.opFailed', { err: res?.error || '' }));
      });
      els.banner.appendChild(quickBtn);
    } else {
      els.banner.hidden = true;
      clearChildren(els.banner);
    }

    const mig = snap?.migration || {};
    if (mig.legacyAsarPatched) {
      els.migrationBanner.hidden = false;
      clearChildren(els.migrationBanner);
      const migTxt = document.createElement('span');
      migTxt.textContent = mig.restoreScheduled
        ? st('sidecar.restoreAsarScheduledBanner')
        : st('sidecar.legacyAsarBanner');
      els.migrationBanner.appendChild(migTxt);
      if (!mig.restoreScheduled) {
        const cleanBtn = document.createElement('button');
        cleanBtn.className = 'ag-sc-btn';
        cleanBtn.textContent = st('sidecar.restoreAsar');
        bindActionButton(cleanBtn, async () => {
          const res = await apiPost('/api/invoke', { route: '/native-migration-restore-asar', body: {} });
          if (res?.restored) {
            showToast(st('sidecar.restoreAsarSuccess'));
          } else if (res?.scheduledAfterExit) {
            showToast(st('sidecar.restoreAsarScheduled'));
          } else if (res?.code === 'backup_missing') {
            showToast(st('sidecar.restoreAsarNoBackup'));
          } else if (res?.code === 'backup_checksum_mismatch') {
            showToast(st('sidecar.restoreAsarBackupCorrupt'));
          } else if (res?.code === 'backup_version_mismatch') {
            showToast(st('sidecar.restoreAsarVersionMismatch', {
              backupVer: res.backupHostVer || '--',
              targetVer: res.targetHostVer || '--'
            }));
          } else if (res?.code === 'file_in_use') {
            showToast(st('sidecar.restoreAsarNeedExit'));
          } else {
            showToast(st('sidecar.opFailed', { err: res?.error || '' }));
          }
          await refreshSnapshot(true);
        });
        els.migrationBanner.appendChild(cleanBtn);
      }
    } else {
      els.migrationBanner.hidden = true;
      clearChildren(els.migrationBanner);
    }

    const proxyMod = snap?.modules?.data?.modules?.proxy || {};
    els.toggleProxyBtn.textContent = proxyMod.enabled ? st('sidecar.on') : st('sidecar.off');
    if (document.activeElement !== els.proxyUrlInput && proxyMod.proxyUrl) {
      els.proxyUrlInput.value = proxyMod.proxyUrl;
    }
    const launchProxyStatus = snap?.modules?.launchProxyStatus || null;
    if (launchProxyStatus && launchProxyStatus.bypassed) {
      const safeProxyAddr = launchProxyStatus.proxyUrlRedacted || '';
      els.proxyDesc.textContent = st('sidecar.proxyBypassedNotice', { url: safeProxyAddr });
      if (els.banner && els.banner.hidden) {
        els.banner.textContent = st('sidecar.proxyBypassedNotice', { url: safeProxyAddr });
        els.banner.hidden = false;
      }
    } else {
      els.proxyDesc.textContent = proxyMod.enabled
        ? st('sidecar.localProxyOn', { url: proxyMod.proxyUrl || '127.0.0.1' })
        : st('sidecar.localProxyDesc');
    }

    const cc = snap?.cloudCodeContext || {};
    const stats = document.getElementById('cv-model-status');
    if (stats) stats.textContent = (cc.customModels || []).map(m => {
      const u = m.usage;
      if (m.conflict) return m.name + ' · 模型编号冲突';
      if (!m.enabled) return m.name + ' · 已停用';
      if (!cc.languageServerConnected) return m.name + ' · 未连接语言服务 ' + (cc.lastErrorCode || '');
      const attempt = m.lastAttempt;
      if (attempt?.state === 'pending') return m.name + ' · 已收到生成请求，等待响应';
      if (attempt?.state === 'failed') return m.name + (attempt.providerStatus
        ? ' · 提供商返回 HTTP ' + attempt.providerStatus : ' · 生成失败，请检查连接或请求格式');
      if (attempt?.state === 'cancelled') return m.name + ' · 请求已取消';
      if (!u && attempt?.state === 'completed') return m.name + ' · 已完成，提供商未返回用量';
      if (!u) return m.name + (m.catalogReady ? ' · 已写入模型目录' : ' · 已连接，等待目录刷新')
        + (m.rolesReady ? ' · 已写入角色列表' : '') + ' · 尚未收到生成请求';
      const rate = u.promptTokenCount && u.cachedContentTokenCount != null
        ? (100 * u.cachedContentTokenCount / u.promptTokenCount).toFixed(1) + '%' : '—';
      return m.name + ' · 最近输入 ' + u.promptTokenCount + ' · 输出 ' + u.candidatesTokenCount + ' · 缓存 ' + rate;
    }).join('\n');
    const ccRunning = Boolean(cc.enabled && cc.running && cc.savedEnabled !== false);
    const ccTempPaused = Boolean(cc.savedEnabled && !cc.enabled);
    els.toggleCcBtn.textContent = ccRunning
      ? st('sidecar.on')
      : (ccTempPaused ? st('sidecar.ctxProxyPaused', null, 'Paused') : st('sidecar.off'));
    const savedStar = cc.savedOverrides?.['*'] ?? cc.overrides?.['*'] ?? '';
    if (document.activeElement !== els.ccLimitInput) {
      if (savedStar !== '') {
        els.ccLimitInput.value = String(savedStar);
      } else if (!els.ccLimitInput.value.trim()) {
        els.ccLimitInput.value = DEFAULT_CC_OVERRIDE_SPEC;
      }
    }
    const formatCcErrorReason = (code, httpStatus, fallbackErr) => {
      if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, fallbackErr || 'Untrusted upstream TLS certificate');
      if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, fallbackErr || 'Upstream request timed out');
      if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus || 502 }, fallbackErr || `Upstream returned HTTP ${httpStatus || 502}`);
      if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, fallbackErr || 'Failed to connect to upstream');
      return fallbackErr || '';
    };
    const ccReason = formatCcErrorReason(cc.lastErrorCode, cc.lastErrorHttpStatus, cc.lastError);
    if (ccRunning) {
      els.ccDesc.textContent = ccReason
        ? `${st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 })} · ${ccReason}`
        : st('sidecar.ctxProxyRunning', { port: cc.port ? ` (127.0.0.1:${cc.port})` : '', n: cc.rewriteCount || 0 });
    } else if (cc.restoreFailed) {
      const detail = ccReason || cc.lastRestoreError || '';
      els.ccDesc.textContent = st('sidecar.ctxProxyRestoreFailed', { reason: detail }, detail);
    } else if (ccTempPaused && cc.bootRetryPending) {
      els.ccDesc.textContent = st('sidecar.ctxProxyBootRetrying', { reason: ccReason }, ccReason);
    } else if (ccTempPaused) {
      els.ccDesc.textContent = st('sidecar.ctxProxyTempPaused', { reason: ccReason }, ccReason || st('sidecar.ctxProxyPaused'));
    } else if (ccReason) {
      els.ccDesc.textContent = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${ccReason}`;
    } else {
      els.ccDesc.textContent = `${st('sidecar.ctxProxyUserOff', null, st('sidecar.off'))} · ${st('sidecar.ctxProxyDesc')}`;
    }
  }

  async function refreshSnapshot(force = false) {
    try {
      const snap = await apiPost('/api/snapshot', {
        conversationId: getConversationId(),
        force
      });
      if (!snap || snap.ok === false) {
        if (force) showToast(st('sidecar.opFailed', { err: snap?.error || '' }));
        return;
      }
      latestSnapshot = snap;
      applyStaticSidecarI18n(snap);
      renderContext(snap.scan);
      renderQuota(snap.quota);
      renderAccounts(snap.accounts);
      renderControls(snap);
    } catch (err) {
      showToast(st('sidecar.opFailed', { err: err?.message || err }));
    }
  }

  bindActionButton(els.refreshBtn, () => refreshSnapshot(true));

  bindActionButton(els.toggleDualBtn, async () => {
    const curMode = latestSnapshot?.nativeBridgeState?.mountMode === 'sidecar-only' ? 'sidecar-only' : 'dual';
    const nextMode = curMode === 'dual' ? 'sidecar-only' : 'dual';
    const res = await apiPost('/api/mount-mode', { mode: nextMode });
    showToast(res?.ok ? (nextMode === 'dual' ? st('sidecar.enableHostUi') : st('sidecar.switchSidebarOnly')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.toggleProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim() || latestSnapshot?.modules?.data?.modules?.proxy?.proxyUrl || 'http://127.0.0.1:7897';
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: !cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? (cur ? st('sidecar.off') : st('sidecar.on')) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveProxyBtn, async () => {
    const cur = Boolean(latestSnapshot?.modules?.data?.modules?.proxy?.enabled);
    const proxyUrl = els.proxyUrlInput.value.trim();
    const res = await apiPost('/api/invoke', {
      route: '/toggle-module',
      body: { name: 'proxy', enable: cur, opts: { proxyUrl } }
    });
    showToast(res?.ok ? st('sidecar.saveProxy') : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  function formatCcSaveError(res) {
    const code = res?.errorCode || res?.lastErrorCode || '';
    const httpStatus = res?.httpStatus || res?.lastErrorHttpStatus || 502;
    if (code === 'cert_untrusted') return st('sidecar.ctxProxyErrCert', null, res?.error || '');
    if (code === 'timeout') return st('sidecar.ctxProxyErrTimeout', null, res?.error || '');
    if (code === 'upstream_http_error') return st('sidecar.ctxProxyErrUpstream', { status: httpStatus }, res?.error || '');
    if (code === 'connect_failed') return st('sidecar.ctxProxyErrConnect', null, res?.error || '');
    return res?.error || '';
  }

  function parseCcInputSpec(rawVal) {
    const s = String(rawVal ?? '').trim();
    if (!s) return null;
    const lower = s.toLowerCase();
    if (lower === 'dynamic' || lower === 'auto') return 'dynamic';
    const pctMatch = lower.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      return Number.isFinite(pct) && pct >= 10 && pct <= 100 ? `${Number(pct.toFixed(2))}%` : null;
    }
    const unitMatch = lower.replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (unitMatch) {
      const mult = unitMatch[2] === 'm' ? 1000000 : (unitMatch[2] === 'k' ? 1000 : 1);
      const tokens = Math.round(Number(unitMatch[1]) * mult);
      return Number.isSafeInteger(tokens) && tokens >= 32000 && tokens <= 2000000 ? tokens : null;
    }
    return null;
  }

  function buildMergedCcOverrides(starSpec) {
    const prev = latestSnapshot?.cloudCodeContext?.savedOverrides;
    const base = (prev && typeof prev === 'object' && !Array.isArray(prev)) ? { ...prev } : {};
    if (starSpec !== null) base['*'] = starSpec;
    return base;
  }

  bindActionButton(els.toggleCcBtn, async () => {
    const cur = Boolean(latestSnapshot?.cloudCodeContext?.savedEnabled ?? latestSnapshot?.cloudCodeContext?.enabled);
    const rawCandidate = els.ccLimitInput.value.trim()
      || latestSnapshot?.cloudCodeContext?.savedOverrides?.['*']
      || latestSnapshot?.cloudCodeContext?.overrides?.['*']
      || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawCandidate);
    if (!cur && spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: !cur, overrides: buildMergedCcOverrides(spec ?? DEFAULT_CC_OVERRIDE_SPEC) }
    });
    showToast(res?.ok ? (!cur ? st('sidecar.on') : st('sidecar.off')) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.saveCcBtn, async () => {
    const rawInput = els.ccLimitInput.value.trim() || DEFAULT_CC_OVERRIDE_SPEC;
    const spec = parseCcInputSpec(rawInput);
    if (spec === null) {
      showToast(st('sidecar.limitRangeErr'));
      return;
    }
    els.ccLimitInput.value = String(spec);
    const res = await apiPost('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: true, overrides: buildMergedCcOverrides(spec) }
    });
    const appliedLabel = res?.savedOverrides?.['*'] ?? spec;
    showToast(res?.ok ? st('sidecar.limitApplied', { val: appliedLabel }) : st('sidecar.opFailed', { err: formatCcSaveError(res) }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.syncShortcutBtn, async () => {
    const res = await apiPost('/api/configure-launcher', { cdpEnabled: true });
    showToast(res?.ok ? st('sidecar.shortcutSynced', { n: res.updated?.length || 0 }) : st('sidecar.opFailed', { err: res?.error || '' }));
    await refreshSnapshot(true);
  });

  bindActionButton(els.relaunchBtn, async () => {
    const res = await apiPost('/api/relaunch', { cdpEnabled: true });
    showToast(res?.ok ? st('sidecar.relaunching') : st('sidecar.opFailed', { err: res?.error || '' }));
  });

  const SIDECAR_POLL_INTERVAL_MS = 20000;
  let snapshotPollTimer = null;
  let lastViewportVisible = false;

  function isPanelViewportVisible() {
    return !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
  }

  function stopSnapshotPolling() {
    if (snapshotPollTimer) {
      clearInterval(snapshotPollTimer);
      snapshotPollTimer = null;
    }
  }

  function startSnapshotPolling() {
    if (snapshotPollTimer || !isPanelViewportVisible()) return;
    snapshotPollTimer = setInterval(() => {
      if (!isPanelViewportVisible()) {
        stopSnapshotPolling();
        return;
      }
      void refreshSnapshot(false);
    }, SIDECAR_POLL_INTERVAL_MS);
  }

  function syncSnapshotPollingVisibility() {
    const visible = isPanelViewportVisible();
    if (!visible) {
      lastViewportVisible = false;
      stopSnapshotPolling();
      return;
    }
    if (!lastViewportVisible) {
      lastViewportVisible = true;
      void refreshSnapshot(false);
    }
    startSnapshotPolling();
  }

  document.addEventListener('visibilitychange', syncSnapshotPollingVisibility);
  window.addEventListener('resize', syncSnapshotPollingVisibility, { passive: true });
  if (typeof ResizeObserver === 'function' && document.documentElement) {
    try {
      const ro = new ResizeObserver(syncSnapshotPollingVisibility);
      ro.observe(document.documentElement);
    } catch { }
  }

  syncSnapshotPollingVisibility();
})();
