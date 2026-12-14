'use strict';

// Install in the isolated preload world. Only inspect open picker rows.
function installModelIcons(sprite, getLabels) {
  const doc = new DOMParser().parseFromString(sprite, 'image/svg+xml');
  const brands = [
    ['openai', /^(chatgpt|gpt|o[134]|codex|openai)([-_.:\d]|$)/],
    ['claude', /^claude/], ['deepseek', /^deepseek/], ['gemini', /^gemini/],
    ['qwen', /^qwen/], ['grok', /^grok/], ['kimi', /^(kimi|moonshot)/],
    ['minimax', /^minimax/], ['zhipu', /^(glm|chatglm)/],
    ['mistral', /^(mistral|mixtral|codestral|devstral)/], ['meta', /^(meta-)?llama/]
  ];
  let labels, pending=false, lastMenu, lastTrigger;
  function paint() {
    pending=false;
    const trigger='[data-testid="model-selector-trigger"]';
    const rows=document.querySelectorAll('[role=menuitem],[role=menuitemradio],[role=option],'+trigger);
    const menu=document.querySelector('[role=menu],[role=listbox]');
    const current=document.querySelector(trigger)?.dataset.modelLabel;
    if(rows.length && (!labels || (menu && menu!==lastMenu) || current!==lastTrigger))
      labels=new Map(getLabels() || []);
    lastMenu=menu;
    lastTrigger=current;
    for (const row of rows) {
      const selected=row.matches(trigger);
      const name=selected ? row.querySelector('[data-testid="model-selector-trigger-label"]')
        : Array.from(row.querySelectorAll('span')).find(el=>labels.has(el.textContent.trim()));
      const label=selected ? name?.firstChild?.textContent.trim() : name?.textContent.trim();
      const icon=row.querySelector('[data-cv-brand]');
      const id=labels.get(label)?.toLowerCase().split('/').pop();
      const brand=id && brands.find(([,pattern])=>pattern.test(id))?.[0];
      if (icon?.dataset.cvBrand===brand) continue;
      icon?.remove();
      if (!brand) continue;
      const symbol=doc.getElementById('cv-logo-'+brand);
      if (!symbol) continue;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.dataset.cvBrand=brand;
      svg.setAttribute('viewBox','0 0 24 24');
      svg.setAttribute('aria-hidden','true');
      svg.style.cssText='width:14px;height:14px;flex:none;pointer-events:none';
      for(const attr of ['fill','fill-rule']) if(symbol.hasAttribute(attr))svg.setAttribute(attr,symbol.getAttribute(attr));
      for(const child of symbol.children)svg.append(document.importNode(child,true));
      const slot=name.previousElementSibling;
      if(slot?.matches('span[data-icon]:empty')){
        svg.style.display='block';
        slot.append(svg);
      } else if(!slot?.matches('[data-icon]'))name.before(svg);
    }
  }
  new MutationObserver(()=>{
    if(!pending){pending=true;requestAnimationFrame(paint);}
  }).observe(document,{subtree:true,childList:true,characterData:true});
  paint();
}
module.exports={installModelIcons};
