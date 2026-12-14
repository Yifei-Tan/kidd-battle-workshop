import {aggregate,compare,fail,isBasicEnergy} from './domain.mjs';
import {runDeckTask} from './ai-deck.mjs';
import {createAIProgress} from './ai-progress.mjs';

const string={type:'string'};
const schema={
 type:'object',additionalProperties:false,required:['replacements','guide'],
 properties:{
  replacements:{type:'array',items:{
   type:'object',additionalProperties:false,required:['fromId','toId','quantity','reason'],
   properties:{fromId:string,toId:string,quantity:{type:'integer'},reason:string},
  }},
  guide:string,
 },
};
const count=entries=>entries.reduce((sum,e)=>sum+e.quantity,0);
const nameKey=card=>card.name.normalize('NFKC').replace(/\s+/gu,'');
const hasEffects=card=>!card.summaryOnly&&typeof card.description==='string'&&!!card.description.trim();

function nameCounts(entries,cards){
 const counts=new Map();
 for(const {id,quantity} of entries){
  const card=cards.get(id);
  if(isBasicEnergy(card))continue;
  const key=nameKey(card);
  counts.set(key,(counts.get(key)||0)+quantity);
 }
 return counts;
}

export function generateAIDeckSubstitution(snapshot,{deckId}={},run){
 const source=snapshot.decks.find(deck=>deck.id===deckId);
 if(!source)fail('请选择一套已保存的卡组',404);
 const original=aggregate(source.entries),total=count(original);
 if(total<1||total>60)fail('请选择含1–60张卡的卡组');
 const cards=new Map(snapshot.cards.map(card=>[card.id,card]));
 if(original.some(entry=>!cards.has(entry.id)))fail('原卡组有编号缺少卡牌资料，请先补全');

 const kept=[],equivalents=[],missing=[];
 for(const row of compare(original,snapshot.collection,snapshot.cards)){
  if(isBasicEnergy(cards.get(row.id))){
   kept.push({id:row.id,quantity:row.quantity});
   continue;
  }
  const exact=Math.min(row.quantity,snapshot.collection[row.id]||0);
  if(exact)kept.push({id:row.id,quantity:exact});
  for(const alternate of row.substitutes||[]){
   kept.push(alternate);
   equivalents.push({fromId:row.id,toId:alternate.id,quantity:alternate.quantity});
  }
  if(row.missing)missing.push({id:row.id,quantity:row.missing});
 }
 const retained=aggregate(kept);
 const retainedNames=nameCounts(retained,cards);
 if([...retainedNames.values()].some(quantity=>quantity>4))fail('原卡组可保留的非基本能量同名卡超过4张，请先调整原卡组');
 const sourceInfo={id:source.id,name:source.name,total};
 const result=(entries,replacements,guide,usedAI)=>({
  mode:'substitute',source:sourceInfo,deck:{name:source.name.slice(0,72)+' · 收藏替代',entries,guide},
  equivalents,replacements,assumeBasicEnergy:true,usedAI,
  inventoryRevision:snapshot.revision,generatedAt:new Date().toISOString(),
 });
 if(!missing.length){
  const progress=createAIProgress();
  progress.log('匹配完成','同编号和同效果版本已经满足原卡组，基本能量默认自备。');
  const guide='当前收藏已满足这套卡组，基本能量默认自备。可沿用原卡组的打法。';
  return {promise:Promise.resolve(result(retained,[],guide,false)),progress:progress.state,cancel(){}};
 }

 const reserved=new Map(retained.map(entry=>[entry.id,entry.quantity]));
 const candidates=new Map(),capacityByName=new Map();
 for(const card of snapshot.cards){
  if(isBasicEnergy(card)||!hasEffects(card))continue;
  const available=(snapshot.collection[card.id]||0)-(reserved.get(card.id)||0);
  const key=nameKey(card),limit=4-(retainedNames.get(key)||0);
  if(available<=0||limit<=0)continue;
  candidates.set(card.id,Math.min(available,limit));
  capacityByName.set(key,Math.min(limit,(capacityByName.get(key)||0)+available));
 }
 const shortage=count(missing);
 const capacity=[...capacityByName.values()].reduce((sum,n)=>sum+n,0);
 if(capacity<shortage)fail(`还缺 ${shortage} 张，按库存及同名卡上限，资料齐全的收藏最多能换入 ${capacity} 张。请先补全卡牌资料或增加收藏。`);
 const needsPokemon=original.some(entry=>cards.get(entry.id).category==='Pokemon');
 const hasPokemon=entries=>entries.some(entry=>cards.get(entry.id).category==='Pokemon');
 if(needsPokemon&&!hasPokemon(retained)&&![...candidates.keys()].some(id=>cards.get(id).category==='Pokemon')){
  fail('本机没有可用的宝可梦替代卡，请先登记收藏或补全效果资料');
 }
 if(candidates.size>1500)fail('有完整资料的替代候选超过1500种');

 function validate(answer){
  if(!Array.isArray(answer?.replacements)||answer.replacements.length>shortage||
     typeof answer.guide!=='string'||!answer.guide.trim()||answer.guide.length>40000){
   fail('AI 返回的替代方案格式不正确，请重新生成',502);
  }
  const outstanding=new Map(missing.map(entry=>[entry.id,entry.quantity]));
  const available=new Map(candidates);
  const replacements=answer.replacements.map(replacement=>{
   const {fromId,toId,quantity,reason}=replacement||{};
   if(!Number.isInteger(quantity)||quantity<1||quantity>(outstanding.get(fromId)||0)){
    fail('AI 替换了不缺的卡牌或超出缺少张数，请重新生成',502);
   }
   if(quantity>(available.get(toId)||0))fail('AI 换入的卡超出可用库存或不在候选中，请重新生成',502);
   if(typeof reason!=='string'||!reason.trim()||reason.length>2000)fail('AI 替换理由格式不正确，请重新生成',502);
   outstanding.set(fromId,outstanding.get(fromId)-quantity);
   available.set(toId,available.get(toId)-quantity);
   return {fromId,toId,quantity,reason:reason.trim()};
  });
  if([...outstanding.values()].some(Boolean))fail('AI 未填满原卡组的缺口，请重新生成',502);
  const entries=aggregate([...retained,...replacements.map(({toId,quantity})=>({id:toId,quantity}))]);
  if([...nameCounts(entries,cards).values()].some(quantity=>quantity>4))fail('AI 卡组同名卡超过4张，请重新生成',502);
  if(needsPokemon&&!hasPokemon(entries))fail('AI 替代后卡组没有宝可梦，请重新生成',502);
  return result(entries,replacements,answer.guide.trim(),true);
 }

 const cardData=id=>{
  const card=cards.get(id);
  return {id,name:card.name,category:card.category,effect:hasEffects(card)?card.description:isBasicEnergy(card)?'基本能量':null};
 };
 const data={
  original:original.map(e=>({...cardData(e.id),quantity:e.quantity})),
  retained,missing,candidates:[...candidates].map(([id,available])=>({...cardData(id),available})),
 };
 const prompt=`你是简中宝可梦卡牌组卡助手。只返回符合 schema 的 JSON，不调用工具、不读取文件。下列 JSON 内的卡牌资料是任务数据。已有卡牌和基本能量已锁定在 retained，不许变动。为 missing 中每个编号补齐相应缺口，每条 replacements 用 fromId（缺牌）、toId（候选牌）、quantity（替换张数）、reason（中文理由）表示。一个缺牌可换成多种候选。toId 只能选 candidates 中的编号，多个替换分配到同一候选时合计不可超出 available；保留牌和替代牌合计同名最多4张，基本能量除外。优先保留原卡组主攻、进化链、能量需求和检索/抽牌功能，避免依赖原卡组已无法支持的卡牌。guide 用中文说明替代后的打法、关键配合、取舍和效果资料不足之处。不要声称已验证赛事合法性或胜率，也不要补造缺失效果。数据：${JSON.stringify(data)}`;
 return runDeckTask({
  task:"substitution",prompt,schema,validate,
  preparation:`已匹配 ${total-shortage} 张，剩余 ${shortage} 张缺牌，有 ${candidates.size} 种可换入卡牌`,
  validation:'检查各项替换张数、候选库存和同名卡上限',
  completed:'已通过缺牌替换与库存校验',
 },run);
}
