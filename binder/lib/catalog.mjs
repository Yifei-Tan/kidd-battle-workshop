import {parseCode, fail} from './domain.mjs';
import {regulationFields} from './regulation.mjs';
let queue=Promise.resolve(),nextAt=0;
export const SOURCE='https://tcg.mik.moe';
// Both card and deck requests share the same rate-limited queue.
export function sourceRequest(endpoint, body) {
  const task=queue.catch(()=>{}).then(async()=>{
    const wait=Math.max(0,nextAt-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));
    nextAt=Date.now()+1200;
    let response;
    try {
      response=await fetch(SOURCE+endpoint,{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
        redirect:'error',signal:AbortSignal.timeout(15000)
      });
    }catch{fail('简中数据源暂时无法连接，请稍后重试。已有卡册和卡组仍可使用。',502);}
    if(!response.ok) fail('简中数据源请求失败（'+response.status+'）',502);
    try{return await response.json();}catch{fail('简中数据源返回了无效数据，请稍后重试',502);}
  });
  queue=task;return task;
}
export async function lookupRemote(input,request=sourceRequest) {
  const ref=parseCode(input);
    const json=await request('/api/v3/card/card-detail',{setCode:ref.setCode.toUpperCase()==='PROMO'?'PROMO':ref.setCode,cardIndex:ref.number});const c=json.data;
    if(json.code!==200||!c?.name||!c?.setCode||!c?.cardIndex) fail('未找到该简中卡牌，请核对系列编码和卡号',404);
    const actual=parseCode(c.setCode+' '+c.cardIndex);
    if(actual.id!==ref.id) fail('来源返回的卡牌编码不一致，已停止录入',502);
    return {id:ref.id,setCode:c.setCode,number:c.cardIndex,name:c.name,language:'zh-CN',
      category:c.cardType||'',rarity:c.rarity||'',description:c.description||'',
      ...(c.pokemonAttr ? {pokemonAttr:c.pokemonAttr,mechanic:c.mechanic??null,label:c.label??null} : {}),
      ...regulationFields(c),
      image:SOURCE+'/static/img/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(c.cardIndex)+'.png',
      source:SOURCE,sourceUrl:SOURCE+'/cards/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(c.cardIndex),
      fetchedAt:new Date().toISOString()};
}
