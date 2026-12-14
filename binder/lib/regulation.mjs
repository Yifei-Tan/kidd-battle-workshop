// Verified against Pokémon China's official page on 2026-11-04.
export const STANDARD_FORMAT={
  id:'zh-CN-standard-2026-09-16',name:'简中标准赛制',region:'中国大陆 · 简体中文',
  effectiveFrom:'2026-09-16',officialUpdatedAt:'2026-09-16',checkedAt:'2026-11-04',
  allowedMarks:['G','H','I','J'],
  basicEnergyNames:['基本草能量','基本火能量','基本水能量','基本雷能量','基本超能量','基本斗能量','基本恶能量','基本钢能量'],
  legacyTrainerNames:['宝可梦捕捉器','宝可梦交替','宝可装置3.0','宝可梦中心的姐姐','博士的研究','裁判','超级球','巢穴球','反击捕捉器','反击增幅器','粉碎之锤','改造之锤','高级球','活力头带','讲究腰带','精灵球','老大的指令','能量回收','能量输送','能量再利用','能量转移','朋友手册','伤药','神奇糖果','西餐厨师','学习装置'],
  notes:['官方列出的太阳&月亮、剑&盾旧版训练家卡可使用，描述按最新卡牌为准。','博士的研究、老大的指令不因人物名称或插画不同而改变卡牌名称。','此记录说明可用卡牌范围，不代替完整卡组合法性检查。'],
  sourceUrl:'https://www.pokemon.cn/tcg-rules-regulation'
};

// null means the source explicitly reports no printed mark. An absent field is unknown.
export function regulationFields(raw,checkedAt=new Date().toISOString()){
  if(!raw||!Object.hasOwn(raw,'regulationMark'))return {};
  const value=raw.regulationMark;
  if(value===null||value==='')return {regulationMark:null,regulationCheckedAt:checkedAt};
  if(typeof value!=='string')return {};
  const mark=value.normalize('NFKC').trim().toUpperCase();
  if(!mark||['无标记','无卡标','NONE'].includes(mark))return {regulationMark:null,regulationCheckedAt:checkedAt};
  return /^[A-Z]$/.test(mark)?{regulationMark:mark,regulationCheckedAt:checkedAt}:{};
}

export function hasRegulationMark(card){return card?.regulationMark===null||/^[A-Z]$/.test(card?.regulationMark||'');}

export function createRegulationRefresh(cards,{lookup,getCard,saveCard,now=()=>new Date().toISOString()}){
  const targets=cards.filter(c=>!hasRegulationMark(c));
  const job={status:'running',total:targets.length,processed:0,updated:0,failed:0,unresolved:0,currentId:'',errors:[],startedAt:now(),finishedAt:null};
  let cancelled=false;
  const promise=(async()=>{
    let networkFailures=0;
    for(const target of targets){
      if(cancelled)break;
      job.currentId=target.id;
      try{
        const detail=await lookup(target.setCode+' '+target.number);
        if(detail.id!==target.id)throw new Error('来源返回的卡牌编号不一致');
        const current=getCard(target.id);
        if(!current){job.unresolved++;}
        else if(hasRegulationMark(detail)){
          // Only update mark metadata; preserve inventory and concurrently refreshed effects.
          saveCard({...current,regulationMark:detail.regulationMark,regulationCheckedAt:detail.regulationCheckedAt||now(),regulationSource:detail.sourceUrl||detail.source||''});
          job.updated++;
        }else{job.unresolved++;if(job.errors.length<20)job.errors.push({id:target.id,error:'数据源未提供可识别的卡标'});}
        networkFailures=0;
      }catch(e){
        job.failed++;if(job.errors.length<20)job.errors.push({id:target.id,error:e.message});
        networkFailures=e.status===502?networkFailures+1:0;
      }
      job.processed++;
      if(networkFailures>=3){job.error='连续三次无法连接数据源，已保留成功结果，请稍后重试剩余卡牌';break;}
    }
    job.status=cancelled?'cancelled':job.error?'error':'complete';job.currentId='';job.finishedAt=now();
    return job;
  })().catch(e=>{job.status='error';job.error=e.message;job.finishedAt=now();return job;});
  return {job,promise,cancel:()=>{cancelled=true;}};
}
