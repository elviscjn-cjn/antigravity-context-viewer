'use strict';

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

const crypto = require('node:crypto');

const LRU_MISS = Symbol('lru_miss');
function createBoundedLru(maxSize) {
  const store = new Map();
  return {
    get(key) {
      if (!store.has(key)) return LRU_MISS;
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      return val;
    },
    set(key, val) {
      if (store.has(key)) store.delete(key);
      store.set(key, val);
      if (store.size > maxSize) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      return val;
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    }
  };
}

const BUILTIN_RATE_CACHE = createBoundedLru(512);
const MODEL_LABEL_CACHE = createBoundedLru(512);
const WINDOWS_CACHE = createBoundedLru(128);
const INDEX_CACHE = createBoundedLru(32);
const LOOKUP_CACHE_MAX_SIZE = 1024;

let cachedSortedRateCount = -1;
let cachedSortedRatePatterns = [];

function getSortedRatePatterns() {
  const keys = Object.keys(rates);
  if (keys.length !== cachedSortedRateCount) {
    cachedSortedRatePatterns = keys
      .sort((a, b) => b.length - a.length)
      .map((id) => [id, '-' + id.replaceAll('.', '-') + '-']);
    cachedSortedRateCount = keys.length;
  }
  return cachedSortedRatePatterns;
}

function cloneResolvedEntry(entry) {
  if (!entry) return entry;
  return {
    ...entry,
    pricing: entry.pricing ? { ...entry.pricing } : entry.pricing
  };
}

function clearPricingCacheForTest() {
  BUILTIN_RATE_CACHE.clear();
  MODEL_LABEL_CACHE.clear();
  WINDOWS_CACHE.clear();
  INDEX_CACHE.clear();
  cachedSortedRateCount = -1;
  cachedSortedRatePatterns = [];
}

function lookupBuiltInRate(rawId) {
  const cacheKey = rawId == null ? '' : String(rawId);
  const cached = BUILTIN_RATE_CACHE.get(cacheKey);
  if (cached !== LRU_MISS) return cached;
  const clean = cacheKey.trim().toLowerCase().split('/').pop() || '';
  if (!clean) return BUILTIN_RATE_CACHE.set(cacheKey, null);
  let rate = rates[clean] || null;
  if (!rate) {
    const stripped = clean
      .replace(/-(?:20\d{2}-\d{2}-\d{2}|20\d{6}|\d{4})$/, '');
    if (stripped && stripped !== clean && rates[stripped]) {
      rate = rates[stripped];
    }
  }
  return BUILTIN_RATE_CACHE.set(cacheKey, rate ? Object.freeze({ ...rate }) : null);
}
function formatExternalModelIdLabel(rawId) {
  const cacheKey = rawId == null ? '' : String(rawId);
  const cached = MODEL_LABEL_CACHE.get(cacheKey);
  if (cached !== LRU_MISS) return cached;
  const clean = cacheKey.trim().split('/').pop() || '';
  if (!clean) return MODEL_LABEL_CACHE.set(cacheKey, '');
  const formatted = clean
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
  return MODEL_LABEL_CACHE.set(cacheKey, formatted);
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

const holidays={2026:[[101,103],[215,223],[404,406],[501,505],[619,621],[925,927],[1001,1007]],
  2027:[[101,103],[205,213],[403,405],[501,505],[609,609],[915,915],[1001,1007]]};
function windows(text){
  if(!text)return [];
  if(typeof text!=='string'||text.length>200)throw Error('时段格式无效');
  const cached=WINDOWS_CACHE.get(text);
  if(cached!==LRU_MISS)return cached;
  const parsed=text.split(',').map(range=>{
    if(!/^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(range.trim()))throw Error('请按 HH:MM-HH:MM 输入 UTC 时段');
    return Object.freeze(range.trim().split('-').map(t=>Number(t.slice(0,2))*60+Number(t.slice(3))));
  });
  return WINDOWS_CACHE.set(text,Object.freeze(parsed));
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
function clampNonNegativeTokenCount(raw){
  if(raw===null||raw===undefined||raw===''||typeof raw==='boolean')return 0;
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:0;
}
function pickNonNegativeTokenCount(usage,keys){
  for(let i=0;i<keys.length;i+=1){
    const val=usage[keys[i]];
    if(val!==undefined&&val!==null)return clampNonNegativeTokenCount(val);
  }
  return 0;
}
function isValidModelSlot(slot){
  return Number.isInteger(slot)&&slot>=0;
}
function quote(p,c,ts){
  if(!p)return null;
  const usage=(c&&typeof c==='object')?c:{};
  const cache=pickNonNegativeTokenCount(usage,[
    'cacheReadTokens',
    'cacheTokens',
    'cache_read_tokens',
    'cache_read_input_tokens',
    'cacheReadInputTokens',
    'cached_tokens',
    'cachedContentTokenCount'
  ]);
  const write=pickNonNegativeTokenCount(usage,[
    'cacheCreationInputTokens',
    'cacheWriteTokens',
    'cache_write_tokens',
    'cache_creation_input_tokens',
    'cache_creation_tokens',
    'cacheWriteInputTokens'
  ]);
  const input=pickNonNegativeTokenCount(usage,['inputTokens','input_tokens']);
  const output=pickNonNegativeTokenCount(usage,['outputTokens','output_tokens']);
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
function buildConfigSignature(config) {
  if (!config || typeof config !== 'object') return '{}';
  const retired = Array.isArray(config.retiredPricing) ? config.retiredPricing : [];
  const providers = Array.isArray(config.providers) ? config.providers : [];
  if (!retired.length && !providers.length) return '{}';
  const normModel = (m) => {
    if (!m || typeof m !== 'object') return null;
    return {
      id: m.id ?? null,
      upstreamId: m.upstreamId ?? null,
      label: m.label ?? null,
      slot: m.slot ?? null,
      levelSlots: m.levelSlots ?? null,
      slug: m.slug ?? null,
      baseEffort: m.baseEffort ?? null,
      effort: m.effort ?? null,
      pricing: m.pricing ?? null
    };
  };
  return JSON.stringify({
    r: retired.map(normModel),
    p: providers.map((p) => ({
      id: p?.id ?? null,
      m: Array.isArray(p?.models) ? p.models.map(normModel) : []
    }))
  });
}

function index(config){
  const cfg = (config && typeof config === 'object') ? config : {};
  const sig = buildConfigSignature(cfg);
  const cachedMatcher = INDEX_CACHE.get(sig);
  if (cachedMatcher !== LRU_MISS) return cachedMatcher;

  const map=new Map(), byId=new Map(), modelEntryMap=new WeakMap();
  const retiredList = Array.isArray(cfg.retiredPricing) ? cfg.retiredPricing : [];
  const retiredSet = new Set(retiredList);
  const providersList = Array.isArray(cfg.providers) ? cfg.providers : [];
  for(const m of [...retiredList,...providersList.flatMap(p=>Array.isArray(p?.models)?p.models:[])]){
    if(!m||typeof m!=='object')continue;
    const rawUpstream=typeof m.upstreamId==='string'?m.upstreamId.trim():'';
    const rawModelId=typeof m.id==='string'?m.id.trim():'';
    const id=(rawUpstream||rawModelId).toLowerCase().split('/').pop()||'';
    const pricingSpec = m.pricing ? Object.freeze({ ...m.pricing }) : (id ? lookupBuiltInRate(id) : null);
    const label=(typeof m.label==='string'&&m.label.trim())
      ? m.label
      : (formatExternalModelIdLabel(rawModelId||id)||rawModelId||id);
    const entry=Object.freeze({
      id,
      pricing:pricingSpec,
      label,
      hasCustomPricing:Boolean(m.pricing)
    });
    modelEntryMap.set(m,entry);
    if(!retiredSet.has(m)&&id)byId.set(id,byId.has(id)?null:entry);
    const levelSlotValues=(m.levelSlots&&typeof m.levelSlots==='object')?Object.values(m.levelSlots):[];
    for(const slot of [m.slot,...levelSlotValues]){
      if(isValidModelSlot(slot))map.set('model_placeholder_m'+slot,entry);
    }
    if(typeof m.slug==='string'&&m.slug.trim())map.set(m.slug.trim().toLowerCase(),entry);
  }
  for(const p of providersList){
    if(!p||typeof p!=='object')continue;
    for(const m of (Array.isArray(p.models)?p.models:[])){
      if(!m||typeof m!=='object')continue;
      const resolvedEntry=(isValidModelSlot(m.slot)?map.get('model_placeholder_m'+m.slot):undefined)||modelEntryMap.get(m);
      if(!resolvedEntry)continue;
      if(typeof m.id!=='string'||!m.id.trim())continue;
      const slug='cv-'+crypto.createHash('sha256').update(JSON.stringify([p.id,m.id,m.baseEffort??m.effort])).digest('hex').slice(0,20);
      map.set(slug,resolvedEntry);
    }
  }
  const aliases=new Map();
  const normalize=s=>String(s||'').toLowerCase().replace(/\s*\((?:none|minimal|low|medium|high|xhigh|max)\)$/,'').replace(/[^a-z0-9]/g,'');
  for(const id of Object.keys(rates))if(/^(gpt-|deepseek-)/.test(id))aliases.set(normalize(id),id);

  aliases.set('deepseekv41flash','deepseek-flash');
  const refineWithResponseModel = (found, rawResp) => {
    if (!found || !rawResp) return found;
    if (/^model_placeholder_/i.test(rawResp) || /^cv-[a-f0-9]{20}/i.test(rawResp)) return found;
    const respId = rawResp.toLowerCase().split('/').pop();
    if (!respId || respId === found.id) return found;
    const respRate = found.hasCustomPricing ? found.pricing : (lookupBuiltInRate(respId) || found.pricing);
    const respLabel = formatExternalModelIdLabel(rawResp) || found.label;
    return Object.freeze({ ...found, id: respId, configuredId: found.id, label: respLabel, pricing: respRate });
  };

  const lookupLru = createBoundedLru(LOOKUP_CACHE_MAX_SIZE);
  const matcher = c => {
    if (!c || typeof c !== 'object') return undefined;
    const f1 = c.modelExactId == null ? '' : String(c.modelExactId);
    const f2 = c.model == null ? '' : String(c.model);
    const f3 = c.requestedModelRaw == null ? '' : String(c.requestedModelRaw);
    const f4 = c.requestedModel == null ? '' : String(c.requestedModel);
    const rawResp = String(
      c.responseModel ||
      c.actualModel ||
      c.chatModel?.responseModel ||
      ''
    ).trim();
    const cacheKey = `${f1}\0${f2}\0${f3}\0${f4}\0${rawResp}`;
    const hit = lookupLru.get(cacheKey);
    if (hit !== LRU_MISS) return cloneResolvedEntry(hit);

    let resolved;
    for(const key of [f1,f2,f3,f4]){
      if(!key)continue;
      const k=key.toLowerCase().replace(/^models\//,'');
      const found=map.get(k)||map.get(k.replace(/-(none|minimal|low|medium|high|xhigh|max)$/,''));
      if(found){
        resolved = refineWithResponseModel(found, rawResp);
        break;
      }
    }
    if (!resolved) {
      const raw=f2.toLowerCase();
      if(/^model_placeholder_m\d+$/i.test(f1) && !/^custom-hermes-|^cv-/.test(raw)){
        const normRaw = normalize(raw);
        const id=aliases.get(normRaw);
        if(id){
          const baseEntry = byId.get(id)||Object.freeze({id,pricing:lookupBuiltInRate(id),label:formatExternalModelIdLabel(id)||id});
          resolved = refineWithResponseModel(baseEntry, rawResp);
        } else {
          const rawClean = raw.trim().replace(/\s*\((?:none|minimal|low|medium|high|xhigh|max)\)$/i, '').trim().replace(/\s+/g, '-');
          if (/^(?:deepseek|gpt)-/.test(rawClean)) {
            const snapRate = lookupBuiltInRate(rawClean);
            if (snapRate) {
              resolved = refineWithResponseModel(
                Object.freeze({ id: rawClean, pricing: snapRate, label: formatExternalModelIdLabel(rawClean) || rawClean }),
                rawResp
              );
            }
          }
        }
      } else if(/^custom-hermes-|^cv-[a-f0-9]{20}/.test(raw)){
        const patterns = getSortedRatePatterns();
        let matchedId;
        for (let i = 0; i < patterns.length; i += 1) {
          if (raw.includes(patterns[i][1])) {
            matchedId = patterns[i][0];
            break;
          }
        }
        const baseEntry = byId.get(matchedId)||Object.freeze({id:matchedId,pricing:lookupBuiltInRate(matchedId),label:matchedId?formatExternalModelIdLabel(matchedId):raw});
        resolved = refineWithResponseModel(baseEntry, rawResp);
      }
    }

    lookupLru.set(cacheKey, resolved);
    return cloneResolvedEntry(resolved);
  };
  return INDEX_CACHE.set(sig, matcher);
}

function externalModelMatcher(filename) {
  const match = index(require('./custom-models').readConfig(filename));
  return call => Boolean(call.externalModel || call.external_model || call.isExternal || call.is_external
    || call.isCustom || call.is_custom || call.externalProvider || match(call)
    || [call.model, call.modelId, call.modelExactId, call.requestedModelRaw, call.requestedModel, call.rawPlaceholderId]
      .some(id => typeof id === 'string' && (/^(?:models\/)?(?:custom-hermes-|cv-[a-f0-9]{20})/i.test(id.trim())
        || match({ model: id.trim() }))));
}

module.exports={rates,validate,quote,index,externalModelMatcher,lookupBuiltInRate,formatExternalModelIdLabel,clearPricingCacheForTest};
