import {parseCode,quantity,aggregate,fail} from './domain.mjs';
import {SOURCE,sourceRequest} from './catalog.mjs';
import {regulationFields} from './regulation.mjs';

export function parseDeckUrl(input) {
  const hint='请填写 tcg.mik.moe/decks/分类编号 或 /decks/list/牌表编号 的网址';
  if(typeof input!=='string'||input.length>2000)fail(hint);
  let url;try{url=new URL(input.trim());}catch{fail(hint);}
  if(url.origin!==SOURCE||url.username||url.password)fail('仅支持 https://tcg.mik.moe 的卡组网址');
  const match=url.pathname.match(/^\/decks\/(list\/)?([1-9]\d*)(\/cards)?\/?$/);
  if(!match||!Number.isSafeInteger(Number(match[2])))fail(hint);
  if(match[1]&&match[3])fail(hint);
  if(match[1])return {kind:'deck',deckId:Number(match[2]),url:SOURCE+'/decks/list/'+match[2]};
  if(match[3]){
    const regulation=url.searchParams.get('regulation')||'';
    if(regulation.length>100||!/^[-A-Za-z0-9.]*$/.test(regulation))fail('统计页赛制参数无效');
    const canonical=new URL(SOURCE+'/decks/'+match[2]+'/cards');if(regulation)canonical.searchParams.set('regulation',regulation);
    return {kind:'statistics',categoryId:Number(match[2]),regulation,url:canonical.href};
  }
  const all=url.searchParams.get('all')==='true';
  const page=Number(url.searchParams.get('page')||1);
  if(!Number.isSafeInteger(page)||page<1||page>100000)fail('分类页码无效');
  const canonical=new URL(SOURCE+'/decks/'+match[2]);
  if(all)canonical.searchParams.set('all','true');if(page>1)canonical.searchParams.set('page',String(page));
  return {kind:'category',categoryId:Number(match[2]),all,page,url:canonical.href};
}

export async function loadRemoteDeck(input,request=sourceRequest) {
  const source=parseDeckUrl(input);
  if(source.kind==='statistics')return loadStatistics(source,request);
  if(source.kind==='category')return loadCategory(source,request);
  const json=await request('/api/v3/deck/detail',{deckId:source.deckId});
  if(json?.code!==200){
    if([401,403].includes(json?.code))fail('该卡组无法公开读取，可能需要在来源网站登录',502);
    fail('无法读取该卡组，请确认卡组存在且可以公开访问',502);
  }
  const data=json.data;
  if(data?.variant?.deckId!==undefined&&data.variant.deckId!==source.deckId)fail('来源返回的牌表编号与链接不一致，已停止导入',502);
  if(!Array.isArray(data?.cards)||!data.cards.length)fail('来源卡组为空或返回格式发生变化',502);
  if(data.cards.length>100)fail('来源卡组超过 100 个条目，暂不支持导入',502);
  const rows=data.cards.map((c,i)=>{
    try {
      if(!c||typeof c.setCode!=='string'||typeof c.cardIndex!=='string'||typeof c.cardName!=='string'||!c.cardName.trim()||c.cardName.length>200)fail('来源卡牌缺少有效的编码或名称');
      const ref=parseCode(c.setCode+' '+c.cardIndex),count=quantity(c.count);
      const name=c.cardName.trim();
      const card={id:ref.id,setCode:c.setCode,number:ref.number,name,language:'zh-CN',category:typeof c.cardType==='string'?c.cardType:'',rarity:typeof c.rarity==='string'?c.rarity:'',description:'',summaryOnly:true,...regulationFields(c),
        image:SOURCE+'/static/img/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(ref.number)+'.png',
        source:SOURCE,sourceUrl:SOURCE+'/cards/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(ref.number),fetchedAt:new Date().toISOString()};
      return {line:i+1,raw:`${count} ${c.setCode} ${ref.number}`,quantity:count,id:ref.id,expectedName:name,card,status:'resolved'};
    }catch(e){return {line:i+1,raw:'来源条目 '+(i+1),status:'error',error:e.message};}
  });
  // Reject aggregate overflow, even when a source repeats the same printing.
  const entries=aggregate(rows.filter(r=>r.status==='resolved').map(r=>({id:r.id,quantity:r.quantity})));
  const sourceName=typeof data.name==='string'?data.name:typeof data.variant?.variantName==='string'?data.variant.variantName:'';
  const name=(sourceName?sourceName+' · #'+source.deckId:'来源卡组 #'+source.deckId).slice(0,80);
  const text=rows.map(r=>r.status==='resolved'?r.raw:'无效来源条目 '+r.line+'：'+r.error).join('\n');
  return {kind:'deck',source:{...source,name},name,text,rows,total:entries.reduce((s,e)=>s+e.quantity,0)};
}

function statisticsCard(c){
  if(!c||typeof c.setCode!=='string'||typeof c.cardIndex!=='string'||typeof c.cardName!=='string'||!c.cardName.trim()||c.cardName.length>200)fail('统计数据缺少有效的卡牌编码或名称',502);
  const ref=parseCode(c.setCode+' '+c.cardIndex);
  return {id:ref.id,setCode:c.setCode,number:ref.number,name:c.cardName.trim(),language:'zh-CN',category:typeof c.cardType==='string'?c.cardType:'',rarity:typeof c.rarity==='string'?c.rarity:'',description:'',summaryOnly:true,...regulationFields(c),
    image:SOURCE+'/static/img/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(ref.number)+'.png',source:SOURCE,sourceUrl:SOURCE+'/cards/'+encodeURIComponent(c.setCode)+'/'+encodeURIComponent(ref.number),fetchedAt:new Date().toISOString()};
}

async function loadStatistics(source,request){
  const detail=await request('/api/v3/deck/category-detail',{id:source.categoryId});
  if(detail?.code!==200||detail.data?.id!==source.categoryId||typeof detail.data?.name!=='string')fail('无法读取卡组分类信息',502);
  const json=await request('/api/v3/deck/core-card',{variant:source.categoryId,...(source.regulation?{regulation:source.regulation}:{}),showPopular:false});
  const data=json?.data;
  if(json?.code!==200||!Array.isArray(data?.list)||!data.list.length)fail('当前统计范围没有卡牌数据，或来源格式发生变化',502);
  if(data.list.length>500||!Number.isSafeInteger(data.total)||data.total<1)fail('来源统计规模无效或超过 500 种卡牌',502);
  if(source.regulation&&data.regulation!==source.regulation)fail('来源返回的赛制与链接不一致，已停止读取',502);
  const ids=new Set();
  const items=data.list.map(c=>{
    const card=statisticsCard(c);
    if(ids.has(card.id))fail('统计数据包含重复版本，已停止读取',502);ids.add(card.id);
    if(typeof c.averageUsage!=='number'||!Number.isFinite(c.averageUsage)||c.averageUsage<0||c.averageUsage>9999||!Array.isArray(c.usage))fail('来源投入数量统计无效',502);
    const distribution=c.usage.map(u=>{
      quantity(u.qty);
      if(!Number.isSafeInteger(u.num)||u.num<0||u.num>data.total)fail('来源携带数量统计无效',502);
      return {quantity:u.qty,decks:u.num};
    });
    return {card,average:c.averageUsage,distribution,quantity:0};
  }).sort((a,b)=>b.average-a.average||a.card.id.localeCompare(b.card.id));
  const actualRegulation=typeof data.regulation==='string'?data.regulation:'';
  const formats=Array.isArray(data.regulationCount)?data.regulationCount.filter(r=>typeof r.regulation==='string'&&/^[-A-Za-z0-9.]+$/.test(r.regulation)&&Number.isSafeInteger(r.count)&&r.count>0).slice(0,50).map(r=>({regulation:r.regulation,count:r.count})):[];
  return {kind:'statistics',source,name:detail.data.name.slice(0,80),sampleCount:data.total,regulation:actualRegulation,formats,items};
}

async function loadCategory(source,request) {
  const detail=await request('/api/v3/deck/category-detail',{id:source.categoryId});
  if(detail?.code!==200||detail.data?.id!==source.categoryId||typeof detail.data?.name!=='string')fail('无法读取卡组分类信息，请核对分类网址',502);
  const recent=await request('/api/v3/deck/category-recent-play',{id:source.categoryId,all:source.all,page:source.page,pageSize:15});
  if(recent?.code!==200||!Array.isArray(recent.data?.list))fail('无法读取分类中的赛事牌表，请稍后重试',502);
  const choices=recent.data.list.map(r=>{
    if(!Number.isSafeInteger(r.deckId)||r.deckId<1)fail('分类数据缺少有效牌表编号，已停止导入',502);
    const text=v=>typeof v==='string'?v.slice(0,200):'';
    return {deckId:r.deckId,url:SOURCE+'/decks/list/'+r.deckId,playerName:text(r.playerName),tournamentName:text(r.tournamentName),date:text(r.date).slice(0,10),rank:Number.isSafeInteger(r.rank)?r.rank:null};
  });
  if(choices.length>100)fail('分类数据超出限制',502);
  const pageNum=Number.isSafeInteger(recent.data.pageNum)&&recent.data.pageNum>0?recent.data.pageNum:source.page;
  return {kind:'category',source,name:detail.data.name.slice(0,200),choices,page:source.page,pageNum};
}
