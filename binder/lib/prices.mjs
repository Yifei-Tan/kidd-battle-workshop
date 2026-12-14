import {fail} from './domain.mjs';
export const PRICE_FINISHES={other:'未标记／其他',ball:'球闪',masterBall:'大师球闪',energyHolo:'能量闪'};
export const priceDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function priceCents(value){
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(String(value)))fail('价格须为 0–1000000 元，最多两位小数；留空不代表零元');
  const cents=Math.round(Number(value)*100);if(cents>100000000)fail('价格不能超过100万元');return cents;
}
export function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
export function validateQuote(q,mode){
  if(!q||typeof q!=='object'||!Number.isInteger(q.amountCents)||q.amountCents<0||q.amountCents>100000000||q.currency!=='CNY'||!validDate(q.asOf))fail('价格记录格式无效');
  if(mode==='manual'&&!['manual','jihuanshe-manual'].includes(q.source))fail('手动价格来源无效');
  if(mode==='market'&&q.source!=='laijika-jihuanshe')fail('行情价格来源无效');
  if(typeof q.updatedAt!=='string'||!Number.isFinite(Date.parse(q.updatedAt)))fail('价格更新时间无效');
  if(q.notes!==undefined&&(typeof q.notes!=='string'||q.notes.length>500))fail('价格备注最多500字');
  if(q.sourceUrl!==undefined&&typeof q.sourceUrl!=='string')fail('价格来源链接格式无效');
  if(q.sourceUrl){let url;try{url=new URL(q.sourceUrl);}catch{fail('价格来源须为有效的 HTTPS 链接');}if(url.protocol!=='https:'||url.username||url.password||q.sourceUrl.length>2000)fail('价格来源须为有效的 HTTPS 链接');}
  if(mode==='market'){
    const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
    if(!uuid.test(q.sourceCardId||'')||!uuid.test(q.sourceSetId||'')||q.sourceUrl!=='https://www.laijika.com/db/card/'+q.sourceCardId+'?set='+q.sourceSetId||typeof q.snapshotAt!=='string'||!Number.isFinite(Date.parse(q.snapshotAt)))fail('转引价格来源记录无效');
  }
  return q;
}
export function validatePriceSlots(slots){
  if(!slots||typeof slots!=='object'||Array.isArray(slots))fail('工艺价格格式无效');
  for(const [finish,modes] of Object.entries(slots)){
    if(!Object.hasOwn(PRICE_FINISHES,finish)||!modes||typeof modes!=='object'||Array.isArray(modes))fail('工艺价格格式无效');
    for(const [mode,q] of Object.entries(modes)){if(!['manual','market'].includes(mode))fail('价格类型无效');validateQuote(q,mode);if(mode==='market'&&q.confirmedFinish!==finish)fail('转引价格工艺记录不一致');}
  }
}
export const selectedQuote=slot=>slot?.manual||slot?.market||null;
export const formatPrice=cents=>'¥'+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
export function pricedQuantities(id,state){
  const q=state.collection[id]||0,m=state.collectionFinishes?.[id]||{};
  return {other:Math.max(0,q-(m.ball||0)-(m.masterBall||0)-(m.energyHolo||0)),ball:m.ball||0,masterBall:m.masterBall||0,energyHolo:m.energyHolo||0};
}
export function valueSummary(ids,state){
  let amountCents=0,priced=0,total=0;
  for(const id of new Set(ids))for(const [finish,q] of Object.entries(pricedQuantities(id,state))){
    total+=q;const quote=selectedQuote(state.valuePrices?.[id]?.[finish]);
    if(quote){amountCents+=quote.amountCents*q;priced+=q;}
  }
  if(!Number.isSafeInteger(amountCents))fail('合计金额超过可精确计算的范围');
  return {amountCents,priced,total,unpriced:total-priced};
}
