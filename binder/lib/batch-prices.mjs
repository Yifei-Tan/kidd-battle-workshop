import {pricedQuantities} from './prices.mjs';

export function matchBatchPrice(candidates,finish,slot={}){
  const exact=candidates.filter(c=>c.suggestedFinish===finish);
  const choices=candidates.filter(c=>c.suggestedFinish===finish||!c.suggestedFinish);
  let selected;
  if(slot.market){
    const bindingKey=slot.market.sourceSetId+':'+slot.market.sourceCardId;
    selected=exact.find(c=>c.key===bindingKey);
    // An explicitly confirmed, otherwise unmapped finish may refresh that same SKU.
    if(!selected)selected=choices.find(c=>!c.suggestedFinish&&c.key===bindingKey&&slot.market.confirmedFinish===finish);
    if(!selected)return {status:'review',reason:'先前绑定的来源版本未找到，请重新核对',candidates:choices};
  }else if(exact.length===1)selected=exact[0];
  else if(exact.length>1)return {status:'review',reason:'同工艺存在多个版本，请选择具体版本',candidates:choices};
  else return {status:choices.length?'review':'unmatched',reason:choices.length?'来源工艺不明确，需手动核对':'没有匹配此工艺的版本',candidates:choices};
  if(!selected.quote)return {status:'no_price',reason:'匹配版本暂无集换价',candidates:choices};
  const previous=slot.market;
  if(previous&&(selected.quote.asOf<previous.asOf||Date.parse(selected.quote.snapshotAt)<Date.parse(previous.snapshotAt)))return {status:'skipped',reason:'保留已有较新参考价',candidates:choices};
  return {status:'ready',reason:slot.manual?'匹配成功；保存后手填价仍优先':'版本匹配，可保存参考价',candidates:choices,selectedKey:selected.key,confirmedBinding:!!previous&&!selected.suggestedFinish};
}

export function batchPriceCounts(rows){
  const counts={pending:0,ready:0,review:0,unmatched:0,no_price:0,failed:0,updated:0,skipped:0};
  for(const row of rows)counts[row.status]=(counts[row.status]||0)+1;
  return counts;
}

export function createBatchPriceJob(state,{id,mode,lookup,apply,now=()=>new Date().toISOString()}){
  const cards=state.cards.filter(c=>state.valueCards.includes(c.id)&&(state.collection[c.id]||0)>0);
  const rows=cards.flatMap(c=>Object.entries(pricedQuantities(c.id,state)).filter(([,q])=>q>0).map(([finish,quantity])=>({id:c.id,name:c.name,finish,quantity,status:'pending',reason:'等待查询',candidates:[],marketAtStart:state.valuePrices?.[c.id]?.[finish]?.market||null})));
  const job={id,mode,status:'running',stage:'查询公开转引快照',total:cards.length,processed:0,currentId:'',rows,counts:batchPriceCounts(rows),startedAt:now(),finishedAt:null};
  let cancelled=false;
  const promise=(async()=>{
    let networkFailures=0;
    for(const c of cards){
      if(cancelled)break;
      job.currentId=c.id;
      try{
        const preview=await lookup(c,{force:job.processed===0});
        for(const row of rows.filter(r=>r.id===c.id))Object.assign(row,matchBatchPrice(preview.candidates,row.finish,state.valuePrices?.[c.id]?.[row.finish]));
        networkFailures=0;
      }catch(e){
        for(const row of rows.filter(r=>r.id===c.id))Object.assign(row,{status:'failed',reason:e.message});
        networkFailures=e.status===502?networkFailures+1:0;
      }
      job.processed++;job.counts=batchPriceCounts(rows);
      if(networkFailures>=3){job.error='连续三次无法读取价格来源，未取得报价的条目保留原价，可稍后重试';break;}
    }
    if(!cancelled&&mode==='auto'){
      job.stage='保存唯一匹配的参考价';
      await apply(rows);
    }
    job.status=cancelled?'cancelled':job.error?'error':'complete';
    job.stage=cancelled?'已停止':job.error?'部分查询失败':'完成';
    job.currentId='';job.finishedAt=now();job.counts=batchPriceCounts(rows);return job;
  })().catch(e=>{job.status='error';job.error=e.message;job.stage='保存失败';job.finishedAt=now();job.counts=batchPriceCounts(rows);return job;});
  return {job,promise,cancel:()=>{cancelled=true;}};
}
