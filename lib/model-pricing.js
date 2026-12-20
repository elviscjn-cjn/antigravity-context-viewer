'use strict';
// USD per million tokens, standard inference. Snapshot 2026-12-15.
// developers.openai.com/api/docs/pricing, platform.claude.com/docs/en/about-claude/pricing,
// api-docs.deepseek.com/quick_start/pricing. Unlisted legacy rates use cc-switch.
const rates = Object.create(null);
function add(ids,input,cache,output,options={}) {
  for(const id of ids.split(' ')) rates[id]={input,cache,output,...options};
}
const long={threshold:272000,scope:'whole',inputFactor:2,outputFactor:1.5};
add('gpt-6.3-astra gpt-6.2-astra',8,.4,40,long);
add('gpt-6.2-sol gpt-6.1-sol',2,.1,10,long);
add('gpt-6.1-terra',1,.05,5,long);
add('gpt-6-sol',2,.2,10,long);
add('gpt-6-astra',10,1,50,long);
add('gpt-6-luna',.1,.01,.5,long);
add('gpt-5.6-sol gpt-5.6',5,.5,30,long);
add('gpt-5.6-terra',2,.2,12,long);
add('gpt-5.6-luna',.2,.02,1.2,long);
add('gpt-5.5',5,.5,30,long);
add('gpt-5.4',2.5,.25,15,long);
add('gpt-5.4-mini',.75,.075,4.5);
add('gpt-5.3-codex gpt-5.2 gpt-5.2-codex',1.75,.175,14);
add('gpt-5.1 gpt-5',1.25,.125,10);
add('gpt-5-mini',.25,.025,2);
add('o3',2,.5,8);
add('o4-mini',1.1,.275,4.4);
const peak={windows:'01:00-04:00,06:00-10:00',peakFactor:2,workdays:true};
add('deepseek-flash deepseek-v4.1-flash-1214 deepseek-v4.1-flash deepseek-v4-flash deepseek-v4-flash-0731 deepseek-v4-flash-vision-exp',.15,.003,.6,peak);
add('deepseek-v4-pro',.66,.022,1.98,peak);
add('deepseek-r1 deepseek-reasoner',.55,.14,2.19);
add('deepseek-v3.2 deepseek-v3 deepseek-chat',.27,.07,1.10);

function lookupBuiltInRate(rawId) {
  const clean = String(rawId || '').trim().toLowerCase().split('/').pop() || '';
  if (!clean) return null;
  if (rates[clean]) return rates[clean];
  // 支持官方日期快照后缀自动回退同家族费率（如 deepseek-v4.1-flash-1214 / -20261214 / gpt-5.4-2026-12-01）
  const stripped = clean
    .replace(/-(?:20\d{2}-\d{2}-\d{2}|20\d{6}|\d{4})$/, '');
  if (stripped && stripped !== clean && rates[stripped]) return rates[stripped];
  return null;
}
function formatExternalModelIdLabel(rawId) {
  const clean = String(rawId || '').trim().split('/').pop() || '';
  if (!clean) return '';
  return clean
    .replace(/-(20\d{6})$/, '')
    .replace(/^(claude-[a-z]+-\d)-(\d)(?=-|$)/i, '$1.$2')
    .split('-')
    .filter(Boolean)
    .map((x) => {
      const low = x.toLowerCase();
      if (low === 'gpt') return 'GPT';
      if (low === 'deepseek') return 'DeepSeek';
      if (low === 'oss') return 'OSS';
      if (/^r\d+$/i.test(x) || /^v\d+(?:\.\d+)*$/i.test(x) || /^o\d+$/i.test(x)) return x.toUpperCase();
      return x[0].toUpperCase() + x.slice(1);
    })
    .join(' ');
}
for(const [ids,input,output,options] of [
  ['claude-opus-5-5',4,20],['claude-opus-5 claude-opus-4-8 claude-opus-4-7 claude-opus-4-6 claude-opus-4-5-20251101',5,25],
  ['claude-sonnet-5-5 claude-sonnet-5',2,10],['claude-sonnet-4-6',3,15],
  ['claude-haiku-5-5',.1,.5,{threshold:100000,scope:'whole',inputFactor:5,outputFactor:5}],
  ['claude-haiku-4-5-20251001',1,5],['claude-fable-5-2',8,40],['claude-fable-5-1 claude-fable-5',10,50]
]) add(ids,input,input/10,output,{write:input*1.25,...options});

for(const [id,price] of Object.entries(rates)){
  if(/^gpt-(6|5\.6)/.test(id))price.write=price.input*1.25;
}
for(const [id,cache] of Object.entries({'claude-opus-5-5':.2,'claude-sonnet-5-5':.1,'claude-fable-5-2':.2,'claude-fable-5-1':.25}))rates[id].cache=cache;

// State Council holiday notices for 2026 and 2027. Weekend makeup days remain off-peak.
const holidays={2026:[[101,103],[215,223],[404,406],[501,505],[619,621],[925,927],[1001,1007]],
  2027:[[101,103],[205,213],[403,405],[501,505],[609,609],[915,915],[1001,1007]]};
function windows(text){
  if(!text)return [];
  if(typeof text!=='string'||text.length>200)throw Error('时段格式无效');
  return text.split(',').map(range=>{
    if(!/^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(range.trim()))throw Error('请按 HH:MM-HH:MM 输入 UTC 时段');
    return range.trim().split('-').map(t=>Number(t.slice(0,2))*60+Number(t.slice(3)));
  });
}
function validate(p){
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('无效价格');
  for(const [k,v] of Object.entries(p)){
    if(k==='workdays'&&typeof v==='boolean')continue;
    if(k==='scope'&&['whole','excess'].includes(v))continue;
    if(k==='windows'){windows(v);continue;}
    if(!['input','cache','output','write','threshold','inputFactor','outputFactor','peakFactor'].includes(k)||
      !Number.isFinite(v)||v<0||v>1e9)throw Error('请检查价格和倍率');
  }
  if(p.input==null||p.output==null)throw Error('自定义价格需填写输入和输出单价');
}
function quote(p,c,ts){
  if(!p)return null;
  const cache=Number(c.cacheReadTokens??c.cacheTokens??c.cache_read_tokens??0);
  const write=Number(c.cacheCreationInputTokens??c.cacheWriteTokens??c.cache_creation_input_tokens??0);
  const input=Math.max(0,Number(c.inputTokens||0));
  const output=Number(c.outputTokens||0);
  const prompt=input+write+cache;
  let factor=1;
  const rules=[];
  if(p.windows){
    if(!ts||!Number.isFinite(+new Date(ts)))return null;
    const d=new Date(ts), minute=d.getUTCHours()*60+d.getUTCMinutes();
    const day=(d.getUTCMonth()+1)*100+d.getUTCDate();
    const off=d.getUTCDay()%6===0||holidays[d.getUTCFullYear()]?.some(([a,b])=>day>=a&&day<=b);
    if((!p.workdays||!off)&&windows(p.windows).some(([a,b])=>a>b?minute>=a||minute<b:minute>=a&&minute<b)){
      factor=p.peakFactor??1;
      rules.push('peak');
    }else rules.push('off-peak');
  }
  const over=p.threshold>0&&prompt>p.threshold;
  const fraction=over?(p.scope==='excess'?(prompt-p.threshold)/prompt:1):0;
  if(over)rules.push(p.scope==='excess'?'excess':'long');
  const inCost=input*p.input+cache*(p.cache??p.input)+write*(p.write??p.input);
  const outCost=output*p.output;
  const costUSD=factor*(inCost*(1+fraction*((p.inputFactor??1)-1))+outCost*(over?(p.outputFactor??1):1))/1e6;
  return Number.isFinite(costUSD)?{costUSD,rules}:null;
}
function index(config){
  const map=new Map(), byId=new Map();
  for(const m of [...(config.retiredPricing||[]),...(config.providers||[]).flatMap(p=>p.models)]){
    const id=(m.upstreamId||m.id).toLowerCase().split('/').pop();
    const entry={id,pricing:m.pricing||lookupBuiltInRate(id),label:m.label||formatExternalModelIdLabel(m.id)||m.id,hasCustomPricing:Boolean(m.pricing)};
    if(!(config.retiredPricing||[]).includes(m))byId.set(id,byId.has(id)?null:entry);
    for(const slot of [m.slot,...Object.values(m.levelSlots||{})])map.set('model_placeholder_m'+slot,entry);
    if(m.slug)map.set(m.slug,entry);
  }
  for(const p of config.providers||[])for(const m of p.models){
    const slug='cv-'+require('node:crypto').createHash('sha256').update(JSON.stringify([p.id,m.id,m.baseEffort??m.effort])).digest('hex').slice(0,20);
    map.set(slug,map.get('model_placeholder_m'+m.slot));
  }
  const aliases=new Map();
  const normalize=s=>String(s||'').toLowerCase().replace(/\s*\((?:none|minimal|low|medium|high|xhigh|max)\)$/,'').replace(/[^a-z0-9]/g,'');
  for(const id of Object.keys(rates))if(/^(gpt-|deepseek-)/.test(id))aliases.set(normalize(id),id);
  // Legacy placeholder rows sometimes retain only the display name. Do not
  // infer shared native families such as Claude from display text.
  aliases.set('deepseekv41flash','deepseek-flash');
  const refineWithResponseModel = (found, callObj) => {
    if (!found || !callObj || typeof callObj !== 'object') return found;
    const rawResp = String(
      callObj.responseModel ||
      callObj.actualModel ||
      callObj.chatModel?.responseModel ||
      ''
    ).trim();
    if (!rawResp || /^model_placeholder_/i.test(rawResp) || /^cv-[a-f0-9]{20}/i.test(rawResp)) return found;
    const respId = rawResp.toLowerCase().split('/').pop();
    if (!respId || respId === found.id) return found;
    // 例如调用别名 deepseek-flash 时上游返回真实快照版本 deepseek-v4.1-flash-1214，自动升级识别标签与精确费率
    const respRate = found.hasCustomPricing ? found.pricing : (lookupBuiltInRate(respId) || found.pricing);
    const respLabel = formatExternalModelIdLabel(rawResp) || found.label;
    return { ...found, id: respId, configuredId: found.id, label: respLabel, pricing: respRate };
  };
  return c=>{
    for(const key of [c.modelExactId,c.model,c.requestedModelRaw,c.requestedModel]){
      const k=String(key||'').toLowerCase().replace(/^models\//,'');
      const found=map.get(k)||map.get(k.replace(/-(none|minimal|low|medium|high|xhigh|max)$/,''));
      if(found)return refineWithResponseModel(found, c);
    }
    const raw=String(c.model||'').toLowerCase();
    if(/^model_placeholder_m\d+$/i.test(c.modelExactId||'') && !/^custom-hermes-|^cv-/.test(raw)){
      const normRaw = normalize(raw);
      const id=aliases.get(normRaw);
      if(id)return refineWithResponseModel(byId.get(id)||{id,pricing:lookupBuiltInRate(id),label:formatExternalModelIdLabel(id)||id}, c);
      const rawClean = raw.trim().replace(/\s*\((?:none|minimal|low|medium|high|xhigh|max)\)$/i, '').trim().replace(/\s+/g, '-');
      if (/^(?:deepseek|gpt)-/.test(rawClean)) {
        const snapRate = lookupBuiltInRate(rawClean);
        if (snapRate) return refineWithResponseModel({ id: rawClean, pricing: snapRate, label: formatExternalModelIdLabel(rawClean) || rawClean }, c);
      }
    }
    if(/^custom-hermes-|^cv-[a-f0-9]{20}/.test(raw)){
      const id=Object.keys(rates).sort((a,b)=>b.length-a.length).find(id=>raw.includes('-'+id.replaceAll('.','-')+'-'));
      return refineWithResponseModel(byId.get(id)||{id,pricing:lookupBuiltInRate(id),label:id?formatExternalModelIdLabel(id):raw}, c);
    }
  };
}
// Native quota consumers must make the same distinction as the billing
// center, including retired and per-effort placeholder slots. Never return
// provider configuration or credentials to a renderer.
function externalModelMatcher(filename) {
  const match = index(require('./custom-models').readConfig(filename));
  return call => Boolean(call.externalModel || call.external_model || call.isExternal || call.is_external
    || call.isCustom || call.is_custom || call.externalProvider || match(call)
    || [call.model, call.modelId, call.modelExactId, call.requestedModelRaw, call.requestedModel, call.rawPlaceholderId]
      .some(id => typeof id === 'string' && (/^(?:models\/)?(?:custom-hermes-|cv-[a-f0-9]{20})/i.test(id.trim())
        || match({ model: id.trim() }))));
}

module.exports={rates,validate,quote,index,externalModelMatcher};
