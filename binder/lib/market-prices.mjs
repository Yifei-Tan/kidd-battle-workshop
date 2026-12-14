import {fail,parseCode} from './domain.mjs';
import {priceCents,validDate} from './prices.mjs';
const ORIGIN='https://www.laijika.com';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const normalize=s=>String(s||'').normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
export function priceCandidate(card,setId,set,row,index,checkedAt=new Date().toISOString()){
  if(set.l!=='zh-CN'||normalize(row.n)!==normalize(card.name)||!UUID.test(row.u||'')||!UUID.test(setId))return null;
  let ref;try{ref=parseCode(row.no);}catch{return null;}
  if(ref.id!==card.id)return null;
  const finishes={'':'other','普卡':'other','普通':'other','球闪':'ball','精灵球闪':'ball','大师球闪':'masterBall','能量闪':'energyHolo'};
  const finish=Object.hasOwn(finishes,row.f||'')?finishes[row.f||'']:null;
  const p=row.p?.jhs;let quote=null;
  if(p&&p.c==='CNY'&&typeof p.a==='number'&&Number.isFinite(p.a)&&p.a>=0&&validDate(p.d)){
    try{quote={amountCents:priceCents(p.a.toFixed(2)),currency:'CNY',asOf:p.d,source:'laijika-jihuanshe',sourceUrl:ORIGIN+'/db/card/'+row.u+'?set='+setId,sourceCardId:row.u,sourceSetId:setId,sourceFinish:row.f||'未注明特殊工艺',sourceNumber:row.no,sourceRarity:row.r||'',snapshotAt:index.generatedAt,updatedAt:checkedAt};}catch{}
  }
  return {key:setId+':'+row.u,name:row.n,number:row.no,setName:set.n,rarity:row.r||'',sourceFinish:row.f||'未注明特殊工艺',suggestedFinish:finish,quote};
}

async function read(url,json=true,max=10*1024*1024){
  if(new URL(url).origin!==ORIGIN)fail('价格来源地址不受支持');
  let response;try{response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{'user-agent':'PTCG-Local-Collection/0.1'}});}catch{fail('公开价格来源暂时无法连接，请稍后重试；已有标价仍保留',502);}
  if(!response.ok)fail('公开价格来源请求失败（'+response.status+'）',502);
  let size=0;const parts=[];
  for await(const chunk of response.body){size+=chunk.length;if(size>max)fail('价格来源响应过大，已停止读取',502);parts.push(chunk);}
  const text=new TextDecoder().decode(Buffer.concat(parts));
  if(!json)return text;
  try{return JSON.parse(text);}catch{fail('公开价格来源格式无效',502);}
}
export function createMarketProvider(request=read){
  let bundle=null,bundleAt=0;
  async function load(force=false){
    if(bundle&&!force&&Date.now()-bundleAt<600000)return bundle;
    const html=await request(ORIGIN+'/db',false,2*1024*1024);
    const path=html.match(/src=["'](\/b\/[a-z0-9]+\/js\/main\.mjs)["']/i)?.[1];
    if(!path)fail('公开价格页面结构已变化，暂时无法读取',502);
    const base=ORIGIN+path.replace(/\/js\/main\.mjs$/,'/data/');
    const index=await request(base+'jhs/db/index.json');
    if(!index?.sets||typeof index.sets!=='object'||!Number.isFinite(Date.parse(index.generatedAt)))fail('公开价格索引格式无效',502);
    bundle={base,index,chunks:new Map()};bundleAt=Date.now();return bundle;
  }
  async function candidates(card,{force=false}={}){
    const {base,index,chunks}=await load(force);
    const sets=Object.entries(index.sets).filter(([id,set])=>UUID.test(id)&&set.l==='zh-CN'&&(normalize(set.c)===normalize(card.setCode)||(normalize(card.setCode)==='30thp'&&/^(?:PR-30th[123]|30TH-V[123])$/i.test(set.c||''))));
    if(sets.length>20)fail('匹配到过多系列，请手动核对版本');
    const items=[];
    for(const [id,set] of sets){
      if(!/^c\d+$/.test(set.f)||!Number.isInteger(set.x)||set.x<0)continue;
      if(!chunks.has(set.f))chunks.set(set.f,await request(base+'jhs/db/c/'+set.f+'.json'));
      const shard=chunks.get(set.f)?.[set.x];
      if(!shard||shard.set?.uuid!==id||!Array.isArray(shard.cards))fail('价格来源卡包信息不一致',502);
      for(const row of shard.cards){const item=priceCandidate(card,id,set,row,index);if(item)items.push(item);}
    }
    const unique=[...new Map(items.map(i=>[i.key,i])).values()];
    return {provider:'laijika-jihuanshe',sourceLabel:'集换价（来集卡公开快照转引）',snapshotAt:index.generatedAt,candidates:unique.slice(0,40),note:'此为公开转引快照，非集换社实时接口；请核对编号、语言、工艺与价格日期。聚合参考价不是单笔成交或承诺收购价。'};
  }
  async function setNames(codes){
    const {index}=await load(true);
    const wanted=new Set(codes.map(code=>code.toUpperCase()));
    const matches=new Map();
    for(const set of Object.values(index.sets)){
      const code=typeof set.c==='string'?set.c.toUpperCase():'';
      if(set.l!=='zh-CN'||!wanted.has(code)||typeof set.n!=='string')continue;
      const name=set.n.trim();
      if(name.length>200||!/[\u3400-\u9fff]/u.test(name)||/未收录|未知|待核实/.test(name))continue;
      if(!matches.has(code))matches.set(code,new Set());
      matches.get(code).add(name);
    }
    const fetchedAt=new Date().toISOString();
    return Object.fromEntries([...matches].filter(([,names])=>names.size===1).map(([code,names])=>[
      code,{name:[...names][0],sourceUrl:ORIGIN+'/db',fetchedAt},
    ]));
  }
  return {candidates,setNames};
}
