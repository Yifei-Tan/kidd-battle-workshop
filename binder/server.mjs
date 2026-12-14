import {generateAIDeck} from './lib/ai-deck.mjs';
import {generateAIDeckSubstitution} from './lib/ai-substitution.mjs';

import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

import {networkInterfaces} from 'node:os';
import {openAccounts} from './lib/accounts.mjs';
import {compare,aggregate,quantity,parseCode,parseDeck,fail,setDisplayName} from './lib/domain.mjs';
import {lookupRemote} from './lib/catalog.mjs';
import {loadRemoteDeck} from './lib/deck-source.mjs';
import {STANDARD_FORMAT,hasRegulationMark,createRegulationRefresh} from './lib/regulation.mjs';
import {PRICE_FINISHES,priceCents,priceDate,validateQuote,validatePriceSlots} from './lib/prices.mjs';
import {createMarketProvider} from './lib/market-prices.mjs';
import {createBatchPriceJob,batchPriceCounts} from './lib/batch-prices.mjs';
import {pricedQuantities} from './lib/prices.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
export function createBinder(dataDir){mkdirSync(dataDir,{recursive:true});

const lanMode=process.argv.includes('--lan')&&!process.argv.includes('--local');
const privateIPv4=/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const lanAddresses=lanMode?[...new Set(Object.values(networkInterfaces()).flat()
  .filter(address=>!address.internal&&address.family==='IPv4'&&privateIPv4.test(address.address))
  .map(address=>address.address))]:[];
async function body(req){
  let total=0,parts=[];for await(const part of req){total+=part.length;if(total>4*1024*1024)fail('请求内容超过 4 MB',413);parts.push(part);}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{fail('无效的 JSON 内容');}
}
function reply(res,status,value){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(value));}
function createAccountStore(dataDir){
  mkdirSync(dataDir,{recursive:true});
  const db=new DatabaseSync(path.join(dataDir,'ptcg.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
   CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, payload TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS set_names(code TEXT PRIMARY KEY, payload TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS collection(id TEXT PRIMARY KEY REFERENCES cards(id), quantity INTEGER NOT NULL CHECK(quantity>=0));
   CREATE TABLE IF NOT EXISTS value_cards(id TEXT PRIMARY KEY REFERENCES cards(id));
   CREATE TABLE IF NOT EXISTS value_prices(id TEXT NOT NULL REFERENCES cards(id),finish TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(id,finish));
   CREATE TABLE IF NOT EXISTS collection_marks(id TEXT PRIMARY KEY REFERENCES cards(id), ball INTEGER NOT NULL, master_ball INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS collection_finishes(id TEXT PRIMARY KEY REFERENCES cards(id), ball INTEGER NOT NULL CHECK(ball>=0), master_ball INTEGER NOT NULL CHECK(master_ball>=0), energy_holo INTEGER NOT NULL DEFAULT 0 CHECK(energy_holo>=0));
   CREATE TABLE IF NOT EXISTS decks(id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT NOT NULL, entries TEXT NOT NULL, updatedAt TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
   INSERT OR IGNORE INTO meta VALUES(1,0);`);
  // Older databases only tracked ball finishes; keep their quantities unchanged.
  if(!db.prepare('PRAGMA table_info(collection_finishes)').all().some(c=>c.name==='energy_holo'))db.exec('ALTER TABLE collection_finishes ADD COLUMN energy_holo INTEGER NOT NULL DEFAULT 0 CHECK(energy_holo>=0)');
  let aiJob=null;
  let regulationRefresh=null;
  let batchPriceRefresh=null;
  const marketProvider=createMarketProvider(),marketPreviews=new Map();
  let setNamesRefresh=null;
  const savedSetNames=()=>Object.fromEntries(db.prepare('SELECT code,payload FROM set_names').all().map(row=>[row.code,JSON.parse(row.payload)]));
  async function refreshSetNames(){
   const known=savedSetNames();
   const codes=[...new Set(db.prepare('SELECT payload FROM cards').all().map(row=>JSON.parse(row.payload).setCode.toUpperCase()))]
    .filter(code=>setDisplayName(code,known)==='未收录中文名称');
   if(!codes.length)return {names:known,pending:[]};
   const fetched=await marketProvider.setNames(codes);
   const save=db.prepare('INSERT OR IGNORE INTO set_names VALUES(?,?)');
   for(const [code,metadata] of Object.entries(fetched))save.run(code,JSON.stringify(metadata));
   const names=savedSetNames();
   return {names,pending:codes.filter(code=>setDisplayName(code,names)==='未收录中文名称')};
  }
  try{
   const result=JSON.parse(readFileSync(path.join(dataDir,'ai-deck-latest.json'),'utf8'));
   if((result.baseline&&result.upgrade)||(result.mode==='substitute'&&result.source&&result.deck))aiJob={status:'complete',result};
  }catch{}
  const revision=()=>db.prepare('SELECT revision FROM meta WHERE id=1').get().revision;
  const cardById=id=>{const row=db.prepare('SELECT payload FROM cards WHERE id=?').get(id);return row?JSON.parse(row.payload):null;};
  function saveCard(card){
    const previous=cardById(card.id);
    if(!hasRegulationMark(card)&&hasRegulationMark(previous))card={...card,regulationMark:previous.regulationMark,regulationCheckedAt:previous.regulationCheckedAt,regulationSource:previous.regulationSource};
    db.prepare('INSERT INTO cards VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(card.id,JSON.stringify(card));
  }
  function state(){
    return {revision:revision(),standardFormat:STANDARD_FORMAT,setNames:savedSetNames(),cards:db.prepare('SELECT payload FROM cards').all().map(c=>JSON.parse(c.payload)),
      valueCards:db.prepare('SELECT id FROM value_cards').all().map(r=>r.id),
      valuePrices:db.prepare('SELECT * FROM value_prices').all().reduce((result,r)=>{(result[r.id]??={})[r.finish]=JSON.parse(r.payload);return result;},{}),
      collectionMarks:Object.fromEntries(db.prepare('SELECT * FROM collection_marks').all().map(r=>[r.id,{ball:!!r.ball,masterBall:!!r.master_ball}])),
      collectionFinishes:Object.fromEntries(db.prepare('SELECT * FROM collection_finishes').all().map(r=>[r.id,{ball:r.ball,masterBall:r.master_ball,energyHolo:r.energy_holo}])),
      collection:Object.fromEntries(db.prepare('SELECT * FROM collection').all().map(r=>[r.id,r.quantity])),
      decks:db.prepare('SELECT * FROM decks ORDER BY updatedAt DESC').all().map(d=>({...d,entries:JSON.parse(d.entries)}))};
  }
  function mutate(expected,run){
    db.exec('BEGIN IMMEDIATE');
    try{if(expected!==revision())fail('数据已在其他窗口更新，请刷新后重试。当前未保存的卡组仍保留。',409);
      run();db.exec('UPDATE meta SET revision=revision+1 WHERE id=1');db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return state();
  }
  async function resolve(code,refresh=false){const ref=parseCode(code);let c=cardById(ref.id);if(!c||c.summaryOnly||refresh){c=await lookupRemote(code);saveCard(c);}return c;}
  const collectionQuantity=id=>db.prepare('SELECT quantity FROM collection WHERE id=?').get(id)?.quantity||0;
  function finishCounts(id){const row=db.prepare('SELECT ball,master_ball,energy_holo FROM collection_finishes WHERE id=?').get(id);return {ball:row?.ball||0,masterBall:row?.master_ball||0,energyHolo:row?.energy_holo||0};}
  function validateFinishCounts(counts,total){
    if(!counts||typeof counts!=='object'||Array.isArray(counts))fail('闪卡数量格式无效');
    quantity(counts.ball,true);quantity(counts.masterBall,true);quantity(counts.energyHolo===undefined?0:counts.energyHolo,true);
    if(counts.ball+counts.masterBall+(counts.energyHolo||0)>total)fail('球闪、大师球闪与能量闪的张数之和不能超过持有总数，请先调整工艺数量');
  }
  function saveFinishCounts(id,counts,total){
    validateFinishCounts(counts,total);
    if(!counts.ball&&!counts.masterBall&&!counts.energyHolo)db.prepare('DELETE FROM collection_finishes WHERE id=?').run(id);
    else db.prepare('INSERT INTO collection_finishes(id,ball,master_ball,energy_holo) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET ball=excluded.ball,master_ball=excluded.master_ball,energy_holo=excluded.energy_holo').run(id,counts.ball,counts.masterBall,counts.energyHolo||0);
  }
  function checkFinish(finish){if(finish!==undefined&&!['other','ball','masterBall','energyHolo'].includes(finish))fail('请选择未标记／其他工艺、球闪、大师球闪或能量闪');}
  function priceSlots(id,finish){const row=db.prepare('SELECT payload FROM value_prices WHERE id=? AND finish=?').get(id,finish);return row?JSON.parse(row.payload):{};}
  function savePriceSlots(id,finish,slots){
    validatePriceSlots({[finish]:slots});
    if(!Object.keys(slots).length)db.prepare('DELETE FROM value_prices WHERE id=? AND finish=?').run(id,finish);
    else db.prepare('INSERT INTO value_prices VALUES(?,?,?) ON CONFLICT(id,finish) DO UPDATE SET payload=excluded.payload').run(id,finish,JSON.stringify(slots));
  }
  function checkPriceCard(id,finish){
    if(typeof id!=='string'||!cardById(id)||!collectionQuantity(id)||!db.prepare('SELECT id FROM value_cards WHERE id=?').get(id))fail('请先将已拥有的卡牌加入价值卡册');
    if(finish!==undefined&&!Object.hasOwn(PRICE_FINISHES,finish))fail('请选择要标价的工艺');
  }
  function applyBatchPrices(rows,selections,expected=revision(),automatic=false){
    const seen=new Set(),updates=[],results=[],current=state(),catalog=new Map(current.cards.map(c=>[c.id,c]));
    for(const selection of selections){
      if(!selection||typeof selection.id!=='string'||typeof selection.finish!=='string'||typeof selection.key!=='string')fail('批量选择格式无效');
      const row=rows.find(r=>r.id===selection.id&&r.finish===selection.finish);
      if(!row)fail('批量结果不包含所选卡牌或工艺');
      const rowKey=row.id+':'+row.finish;if(seen.has(rowKey))fail('同一工艺不可重复保存');seen.add(rowKey);
      const candidate=row.candidates.find(c=>c.key===selection.key);
      if(!candidate?.quote)fail('所选版本暂无报价，请重新查询');
      if(candidate.suggestedFinish&&candidate.suggestedFinish!==row.finish)fail('所选版本与本地工艺不一致');
      if(!candidate.suggestedFinish&&selection.finishConfirmed!==true)fail('来源工艺不明确，请手动核对后选择');
      const owned=(pricedQuantities(row.id,current)[row.finish]||0)>0;
      const slot=priceSlots(row.id,row.finish),previous=slot.market,quote=candidate.quote;
      let reason;
      if(!owned||!current.valueCards.includes(row.id))reason='已移出价值卡册或不再持有此工艺，已跳过';
      else if(catalog.get(row.id)?.name!==row.name)reason='卡牌资料已变化，请重新查询';
      else if(automatic&&JSON.stringify(previous||null)!==JSON.stringify(row.marketAtStart||null))reason='查询期间价格已被修改或删除，已跳过';
      else if(previous&&(quote.asOf<previous.asOf||Date.parse(quote.snapshotAt)<Date.parse(previous.snapshotAt)))reason='保留已有较新参考价';
      else if(automatic&&previous&&(previous.sourceCardId!==quote.sourceCardId||previous.sourceSetId!==quote.sourceSetId))reason='来源绑定已变化，请重新核对';
      if(reason){results.push({row,status:'skipped',reason});continue;}
      slot.market={...quote,confirmedFinish:row.finish};
      updates.push({id:row.id,finish:row.finish,slot});
      results.push({row,status:'updated',key:candidate.key,reason:slot.manual?'参考价已更新；手填价仍优先':'参考价已更新（保留原始价格日期）'});
    }
    // All writes share one transaction/revision; a bad selection cannot partially save.
    let result;
    if(updates.length)result=mutate(expected,()=>{for(const update of updates)savePriceSlots(update.id,update.finish,update.slot);});
    else{if(expected!==revision())fail('数据已变化，请刷新后重新确认',409);result=state();}
    for(const item of results)Object.assign(item.row,{status:item.status,reason:item.reason,selectedKey:'',...(item.key?{savedKey:item.key}:{})});
    return result;
  }
  function addFinish(id,finish,count,total){
    const counts=finishCounts(id);
    if(['ball','masterBall','energyHolo'].includes(finish))counts[finish]+=count;
    saveFinishCounts(id,counts,total);
  }
  function checkEntries(entries){
    const normalized=aggregate(entries);for(const e of normalized)if(!cardById(e.id))fail('卡牌尚未解析：'+e.id);
    if(!normalized.length)fail('请至少加入一张卡牌');return normalized;
  }
  function deckFields(body){
    if(typeof body.name!=='string'||!body.name.trim()||body.name.length>80)fail('卡组名称需要 1–80 个字符');
    if(typeof body.notes!=='string'||body.notes.length>2000)fail('备注最多 2000 个字符');
    return {name:body.name.trim(),notes:body.notes,entries:checkEntries(body.entries)};
  }
  function validateBackup(b){
    if(!b||b.schemaVersion!==1||!Array.isArray(b.cards)||!Array.isArray(b.decks)||!b.collection||typeof b.collection!=='object'||Array.isArray(b.collection))fail('备份格式或版本不兼容');
    if(b.cards.length>30000||b.decks.length>1000)fail('备份内容超出原型限制');
    if(b.setNames!==undefined){
      if(!b.setNames||typeof b.setNames!=='object'||Array.isArray(b.setNames)||Object.keys(b.setNames).length>30000)fail('扩展包名称备份无效');
      for(const [code,metadata] of Object.entries(b.setNames)){
        if(!/^[A-Z0-9.-]{1,40}$/.test(code)||!metadata||typeof metadata.name!=='string'||!metadata.name.trim()||metadata.name.length>200||
           !/[\u3400-\u9fff]/u.test(metadata.name)||metadata.sourceUrl!=='https://www.laijika.com/db'||!Number.isFinite(Date.parse(metadata.fetchedAt)))fail('扩展包名称备份无效');
      }
    }
    const ids=new Set(),deckIds=new Set();
    for(const c of b.cards){
      if(!c||typeof c.name!=='string'||!c.name||c.name.length>200||c.language!=='zh-CN'||parseCode(c.setCode+' '+c.number).id!==c.id||ids.has(c.id))fail('备份包含无效或重复卡牌');
      if(Object.hasOwn(c,'regulationMark')&&!hasRegulationMark(c))fail('备份包含无效卡标');
      if(c.regulationCheckedAt!==undefined&&(typeof c.regulationCheckedAt!=='string'||!Number.isFinite(Date.parse(c.regulationCheckedAt))))fail('备份包含无效卡标核实时间');
      if(c.image&&!/^https:\/\/tcg\.mik\.moe\/static\/img\/[A-Za-z0-9.%_-]+\/[A-Za-z0-9.%_-]+\.png$/.test(c.image))fail('备份包含不支持的图片地址');
      ids.add(c.id);
    }
    for(const [id,q] of Object.entries(b.collection)){if(!ids.has(id))fail('收藏引用了未知卡牌');quantity(q,true);}
    if(b.valueCards!==undefined&&(!Array.isArray(b.valueCards)||b.valueCards.length>30000||b.valueCards.some(id=>typeof id!=='string'||!ids.has(id))||new Set(b.valueCards).size!==b.valueCards.length))fail('价值卡册备份无效');
    if(b.valuePrices!==undefined){
      if(!b.valuePrices||typeof b.valuePrices!=='object'||Array.isArray(b.valuePrices)||Object.keys(b.valuePrices).length>30000)fail('价格备份格式无效');
      for(const [id,slots] of Object.entries(b.valuePrices)){if(!ids.has(id))fail('价格引用了未知卡牌');validatePriceSlots(slots);}
    }
    if(b.collectionMarks!==undefined){
      if(!b.collectionMarks||typeof b.collectionMarks!=='object'||Array.isArray(b.collectionMarks)||Object.keys(b.collectionMarks).length>30000)fail('闪卡标记备份格式无效');
      for(const [id,marks] of Object.entries(b.collectionMarks))if(!ids.has(id)||!marks||typeof marks.ball!=='boolean'||typeof marks.masterBall!=='boolean')fail('备份包含无效闪卡标记');
    }
    if(b.collectionFinishes!==undefined){
      if(!b.collectionFinishes||typeof b.collectionFinishes!=='object'||Array.isArray(b.collectionFinishes)||Object.keys(b.collectionFinishes).length>30000)fail('闪卡数量备份格式无效');
      for(const [id,counts] of Object.entries(b.collectionFinishes)){
        if(!ids.has(id))fail('闪卡数量引用了未知卡牌');
        validateFinishCounts(counts,b.collection[id]||0);
      }
    }
    for(const d of b.decks){
      if(!d||typeof d.id!=='string'||d.id.length>100||deckIds.has(d.id)||typeof d.name!=='string'||!d.name.trim()||d.name.length>80||typeof d.notes!=='string'||d.notes.length>2000)fail('备份包含无效卡组');
      deckIds.add(d.id);const entries=aggregate(d.entries);if(!entries.length||entries.some(e=>!ids.has(e.id)))fail('卡组引用无效');d.entries=entries;
    }
    return b;
  }
    return {
      async handle(req,res,p){
      if(p==='/api/play'&&req.method==='GET'){
        const {cards,collection,decks}=state();
        const ids=new Set(decks.flatMap(d=>d.entries.map(e=>e.id)));
        return reply(res,200,{schemaVersion:1,cards:cards.filter(c=>ids.has(c.id)),decks:decks.map(({id,name,entries})=>({
          id,name,entries,missing:compare(entries,collection,cards).reduce((sum,row)=>sum+row.missing,0)
        }))});
      }
      if(p==='/api/state'&&req.method==='GET')return reply(res,200,state());
      if(p==='/api/backup'&&req.method==='GET')return reply(res,200,{schemaVersion:1,exportedAt:new Date().toISOString(),...state()});
      if(p.startsWith('/api/')){
        if(!['POST','PUT','DELETE'].includes(req.method))fail('不支持的操作',405);
        const b=await body(req);
        if(p==='/api/set-names-refresh'&&req.method==='POST'){
          if(!setNamesRefresh)setNamesRefresh=refreshSetNames().finally(()=>{setNamesRefresh=null;});
          return reply(res,200,await setNamesRefresh);
        }
        if(p==='/api/value-prices-batch-status'&&req.method==='POST')return reply(res,200,batchPriceRefresh?.job||{status:'idle'});
        if(p==='/api/value-prices-batch-cancel'&&req.method==='POST'){batchPriceRefresh?.cancel();return reply(res,200,{ok:true});}
        if(p==='/api/value-prices-batch'&&req.method==='POST'){
          if(!['preview','auto'].includes(b.mode))fail('请选择批量查价或自动更新');
          if(batchPriceRefresh?.job.status==='running')fail('已有批量查价任务正在进行',409);
          const snapshot=state();
          if(!snapshot.valueCards.some(id=>snapshot.collection[id]>0))fail('价值卡册暂无已拥有的卡牌');
          batchPriceRefresh=createBatchPriceJob(snapshot,{id:randomUUID(),mode:b.mode,lookup:(card,options)=>marketProvider.candidates(card,options),apply:rows=>applyBatchPrices(rows,rows.filter(r=>r.status==='ready').map(r=>({id:r.id,finish:r.finish,key:r.selectedKey,finishConfirmed:r.confirmedBinding})),revision(),true)});
          return reply(res,202,batchPriceRefresh.job);
        }
        if(p==='/api/value-prices-batch-apply'&&req.method==='POST'){
          const job=batchPriceRefresh?.job;
          if(!job||job.id!==b.jobId||job.status==='running'||Date.now()-Date.parse(job.finishedAt)>15*60000)fail('批量预览已失效，请重新查价',409);
          if(!Array.isArray(b.selections)||!b.selections.length||b.selections.length>job.rows.length)fail('请先选择要保存的版本');
          const result=applyBatchPrices(job.rows,b.selections,b.revision);
          job.counts=batchPriceCounts(job.rows);return reply(res,200,result);
        }
        if(p==='/api/value-price-candidates'&&req.method==='POST'){
          checkPriceCard(b.id);
          const preview=await marketProvider.candidates(cardById(b.id),{force:b.refresh===true});
          if(marketPreviews.size>=1000)marketPreviews.delete(marketPreviews.keys().next().value);
          marketPreviews.set(b.id,{...preview,expires:Date.now()+15*60000});
          return reply(res,200,preview);
        }
        if(p==='/api/value-market-price'&&req.method==='PUT'){
          checkPriceCard(b.id,b.finish);if(!Object.hasOwn(PRICE_FINISHES,b.finish))fail('请选择要标价的工艺');
          const preview=marketPreviews.get(b.id),candidate=preview?.candidates.find(c=>c.key===b.key);
          if(!candidate?.quote||preview.expires<Date.now())fail('价格预览已失效或无报价，请重新查询',409);
          if(candidate.suggestedFinish&&candidate.suggestedFinish!==b.finish)fail('所选工艺与来源版本不一致');
          if(!candidate.suggestedFinish&&b.finishConfirmed!==true)fail('来源工艺需手动核对，请明确选择对应工艺');
          return reply(res,200,mutate(b.revision,()=>{const slots=priceSlots(b.id,b.finish);slots.market={...candidate.quote,confirmedFinish:b.finish};savePriceSlots(b.id,b.finish,slots);}));
        }
        if(p==='/api/value-prices'&&['PUT','DELETE'].includes(req.method)){
          checkPriceCard(b.id,b.finish);
          if(!Object.hasOwn(PRICE_FINISHES,b.finish))fail('请选择要标价的工艺');
          let quote;
          if(req.method==='PUT')quote=validateQuote({amountCents:priceCents(b.amount),currency:'CNY',source:b.source||'manual',sourceUrl:b.sourceUrl||'',asOf:b.asOf||priceDate(),notes:b.notes||'',updatedAt:new Date().toISOString()},'manual');
          const mode=b.mode||'manual';if(!['manual','market'].includes(mode))fail('价格类型无效');
          return reply(res,200,mutate(b.revision,()=>{const slots=priceSlots(b.id,b.finish);if(req.method==='DELETE')delete slots[mode];else slots.manual=quote;savePriceSlots(b.id,b.finish,slots);}));
        }
        if(p==='/api/regulation-refresh-status'&&req.method==='POST')return reply(res,200,regulationRefresh?.job||{status:'idle'});
        if(p==='/api/regulation-refresh-cancel'&&req.method==='POST'){regulationRefresh?.cancel();return reply(res,200,{ok:true});}
        if(p==='/api/regulation-refresh'&&req.method==='POST'){
          if(regulationRefresh?.job.status==='running')return reply(res,202,regulationRefresh.job);
          regulationRefresh=createRegulationRefresh(state().cards,{lookup:lookupRemote,getCard:cardById,saveCard});
          return reply(res,202,regulationRefresh.job);
        }
        if(p==='/api/ai-deck-status'&&req.method==='POST')return reply(res,200,aiJob?{status:aiJob.status,result:aiJob.result,error:aiJob.error,progress:aiJob.progress,serverTime:Date.now()}:{status:'idle'});
        if(p==='/api/ai-deck-cancel'&&req.method==='POST'){aiJob?.cancel?.();return reply(res,200,{ok:true});}
        if(p==='/api/ai-deck'&&req.method==='POST'){
          if(aiJob?.status==='running')fail('已有AI组卡任务正在运行',409);
          if(b.mode!==undefined&&!['build','substitute'].includes(b.mode))fail('无效的组卡模式');
          const snapshot=state();
          const task=b.mode==='substitute'?generateAIDeckSubstitution(snapshot,b):generateAIDeck(snapshot,b);
          const job={status:'running',cancel:task.cancel,progress:task.progress};aiJob=job;
          task.promise.then(result=>{writeFileSync(path.join(dataDir,'ai-deck-latest.json'),JSON.stringify(result,null,2));job.result=result;job.status='complete';}).catch(e=>{job.status='error';job.error=e.message;});
          return reply(res,202,{status:'running'});
        }
        if(p==='/api/lookup'&&req.method==='POST')return reply(res,200,await resolve(b.code,b.refresh===true));
        if(p==='/api/collection-batch'&&req.method==='POST'){
          const entries=checkEntries(b.entries);
          if(b.entries.some(e=>e.valuable!==undefined&&typeof e.valuable!=='boolean'))fail('价值卡册选项必须为布尔值');
          for(const e of b.entries)checkFinish(e.finish);
          if(!entries.length)fail('请至少录入一张卡牌');
          return reply(res,200,mutate(b.revision,()=>{
            const get=db.prepare('SELECT quantity FROM collection WHERE id=?');
            const put=db.prepare('INSERT INTO collection VALUES(?,?) ON CONFLICT(id) DO UPDATE SET quantity=excluded.quantity');
            for(const e of entries){const next=quantity((get.get(e.id)?.quantity||0)+e.quantity);put.run(e.id,next);}
            for(const e of b.entries)addFinish(e.id,e.finish,e.quantity,collectionQuantity(e.id));
            for(const e of b.entries)if(e.valuable)db.prepare('INSERT OR IGNORE INTO value_cards VALUES(?)').run(e.id);
          }));
        }
        if(p==='/api/value-cards'&&req.method==='PUT'){
          if(typeof b.id!=='string'||!cardById(b.id)||typeof b.valuable!=='boolean')fail('价值卡册参数无效');
          if(b.valuable&&!(db.prepare('SELECT quantity FROM collection WHERE id=?').get(b.id)?.quantity>0))fail('请先将卡牌加入收藏');
          return reply(res,200,mutate(b.revision,()=>{if(b.valuable)db.prepare('INSERT OR IGNORE INTO value_cards VALUES(?)').run(b.id);else db.prepare('DELETE FROM value_cards WHERE id=?').run(b.id);}));
        }
        if(p==='/api/collection-marks'&&req.method==='PUT'){
          if(typeof b.id!=='string'||!cardById(b.id)||!(db.prepare('SELECT quantity FROM collection WHERE id=?').get(b.id)?.quantity>0))fail('只能标记已拥有的卡牌');
          if(typeof b.ball!=='boolean'||typeof b.masterBall!=='boolean')fail('闪卡标记必须是布尔值');
          return reply(res,200,mutate(b.revision,()=>{
            if(!b.ball&&!b.masterBall)db.prepare('DELETE FROM collection_marks WHERE id=?').run(b.id);
            else db.prepare('INSERT INTO collection_marks VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET ball=excluded.ball,master_ball=excluded.master_ball').run(b.id,Number(b.ball),Number(b.masterBall));
          }));
        }
        if(p==='/api/collection-finishes'&&req.method==='PUT'){
          if(typeof b.id!=='string'||!cardById(b.id))fail('请先查询卡牌');
          return reply(res,200,mutate(b.revision,()=>{
            const total=collectionQuantity(b.id);if(!total)fail('只能设置已拥有卡牌的工艺数量');
            saveFinishCounts(b.id,{ball:b.ball,masterBall:b.masterBall,energyHolo:b.energyHolo===undefined?finishCounts(b.id).energyHolo:b.energyHolo},total);
            db.prepare('DELETE FROM collection_marks WHERE id=?').run(b.id);
          }));
        }
        if(p==='/api/collection'&&req.method==='PUT'){
          quantity(b.quantity,true);if(!cardById(b.id))fail('请先查询卡牌');
          if(b.valuable!==undefined&&typeof b.valuable!=='boolean')fail('价值卡册选项必须为布尔值');
          if(b.valuable&&b.quantity===0)fail('请先将卡牌加入收藏');
          checkFinish(b.finish);
          return reply(res,200,mutate(b.revision,()=>{
            const delta=b.quantity-collectionQuantity(b.id);
            if(['ball','masterBall','energyHolo'].includes(b.finish)&&delta<=0)fail('选择工艺录入时，新增数量必须大于 0；已有卡牌请修改工艺数量');
            addFinish(b.id,b.finish,Math.max(0,delta),b.quantity);
            db.prepare('INSERT INTO collection VALUES(?,?) ON CONFLICT(id) DO UPDATE SET quantity=excluded.quantity').run(b.id,b.quantity);
            if(!b.quantity)db.prepare('DELETE FROM collection_marks WHERE id=?').run(b.id);
            if(b.valuable)db.prepare('INSERT OR IGNORE INTO value_cards VALUES(?)').run(b.id);
          }));
        }
        if(p==='/api/decks'&&req.method==='POST'){
          const d=deckFields(b),id=randomUUID();
          return reply(res,200,{...mutate(b.revision,()=>db.prepare('INSERT INTO decks VALUES(?,?,?,?,?)').run(id,d.name,d.notes,JSON.stringify(d.entries),new Date().toISOString())),savedDeckId:id});
        }
        if(p.startsWith('/api/decks/')&&['PUT','DELETE'].includes(req.method)){
          const id=decodeURIComponent(p.slice('/api/decks/'.length));if(!db.prepare('SELECT id FROM decks WHERE id=?').get(id))fail('卡组不存在',404);
          if(req.method==='DELETE')return reply(res,200,mutate(b.revision,()=>db.prepare('DELETE FROM decks WHERE id=?').run(id)));
          const d=deckFields(b);return reply(res,200,mutate(b.revision,()=>db.prepare('UPDATE decks SET name=?,notes=?,entries=?,updatedAt=? WHERE id=?').run(d.name,d.notes,JSON.stringify(d.entries),new Date().toISOString(),id)));
        }
        if(p==='/api/import-preview'&&req.method==='POST'){
          const parsed=parseDeck(b.text);const local=new Map();const results=[];
          // Serial, rate-limited lookups. Never treat an unresolved row as zero missing.
          for(const row of parsed){
            if(row.status==='error'){results.push(row);continue;}
            try{const card=local.get(row.id)||await resolve(row.setCode+' '+row.number);local.set(row.id,card);
              const mismatch=row.expectedName&&row.expectedName!==card.name;
              results.push({...row,card,status:mismatch?'conflict':'resolved',error:mismatch?'名称与编码对应的卡牌不同，请核对并修改原文':''});
            }catch(e){results.push({...row,status:'error',error:e.message});}
          }
          return reply(res,200,{rows:results});
        }
        if(p==='/api/import-url-preview'&&req.method==='POST'){
          const preview=await loadRemoteDeck(b.url);
          if(preview.kind==='category')return reply(res,200,preview);
          if(preview.kind==='statistics'){
            for(const item of preview.items){const existing=cardById(item.card.id);if(existing&&!existing.summaryOnly)item.card=existing;else saveCard(item.card);}
            return reply(res,200,preview);
          }
          for(const row of preview.rows){
            if(row.status!=='resolved')continue;
            const existing=cardById(row.card.id);
            // Preserve richer card detail already present in the local catalogue.
            if(existing&&!existing.summaryOnly){row.card=existing;}
            else saveCard(row.card);
          }
          return reply(res,200,preview);
        }
        if(p==='/api/restore'&&req.method==='POST'){
          if(batchPriceRefresh?.job.status==='running')fail('正在批量查价，请先停止任务再恢复备份',409);
          if(regulationRefresh?.job.status==='running')fail('正在补全卡标，请先停止补全再恢复备份',409);
          const backup=validateBackup(b.backup);
          if(b.revision!==revision())fail('数据发生变化，请刷新后重新恢复',409);
          const snapshot={schemaVersion:1,exportedAt:new Date().toISOString(),...state()};
          const filename='before-restore-'+Date.now()+'.json';writeFileSync(path.join(dataDir,filename),JSON.stringify(snapshot,null,2));
          const result=mutate(b.revision,()=>{
            db.exec('DELETE FROM value_prices; DELETE FROM value_cards; DELETE FROM collection_finishes; DELETE FROM collection_marks; DELETE FROM collection; DELETE FROM decks; DELETE FROM cards;');
            for(const c of backup.cards)saveCard(c);
            for(const [code,metadata] of Object.entries(backup.setNames||{}))db.prepare('INSERT OR IGNORE INTO set_names VALUES(?,?)').run(code,JSON.stringify(metadata));
            for(const [id,q] of Object.entries(backup.collection))db.prepare('INSERT INTO collection VALUES(?,?)').run(id,q);
            for(const id of backup.valueCards||[])db.prepare('INSERT INTO value_cards VALUES(?)').run(id);
            for(const [id,slots] of Object.entries(backup.valuePrices||{}))for(const [finish,modes] of Object.entries(slots))savePriceSlots(id,finish,modes);
            for(const [id,m] of Object.entries(backup.collectionMarks||{}))db.prepare('INSERT INTO collection_marks VALUES(?,?,?)').run(id,Number(m.ball),Number(m.masterBall));
            for(const [id,counts] of Object.entries(backup.collectionFinishes||{}))saveFinishCounts(id,counts,backup.collection[id]||0);
            for(const d of backup.decks)db.prepare('INSERT INTO decks VALUES(?,?,?,?,?)').run(d.id,d.name,d.notes,JSON.stringify(d.entries),new Date().toISOString());
          });return reply(res,200,{...result,snapshotFile:filename});
        }
        fail('接口不存在',404);
      }
      },
      close(){aiJob?.cancel?.();regulationRefresh?.cancel();batchPriceRefresh?.cancel();db.close();},
    };
}
const staticFiles={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/icon.svg':'icon.svg','/domain.mjs':'../lib/domain.mjs','/prices.mjs':'../lib/prices.mjs'};
const accounts=openAccounts(dataDir);
const stores=new Map();
async function handle(req,res){
  try{
    const host=req.headers.host;
    const peer=(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    const local=peer==='127.0.0.1'||peer==='::1';
    if(!local&&(!lanMode||!privateIPv4.test(peer)))fail('卡匣仅允许本机或局域网访问',403);
    if(!['localhost','127.0.0.1',...lanAddresses].includes(host?.split(':')[0]))fail(lanMode?'请使用启动日志中的本机或局域网地址访问':'仅允许本机访问',403);
    if(req.headers.origin&&req.headers.origin!=='http://'+host)fail('请求来源不受支持',403);
    const p=new URL(req.url,'http://127.0.0.1').pathname;
    if((!local||!['localhost','127.0.0.1'].includes(host.split(':')[0]))&&['/api/ai-deck','/api/ai-deck-cancel'].includes(p))fail('请在主机本机操作 AI 组卡或换牌',403);
    if(p==='/api/session'&&req.method==='GET'){
      const session=accounts.session(req);
      return reply(res,200,{user:session?.user||null,token:session?.token||null});
    }
    if(['/api/login','/api/register'].includes(p)&&req.method==='POST'){
      const input=await body(req);
      if(p==='/api/register')await accounts.create(input.username,input.password);
      return reply(res,200,await accounts.login(input.username,input.password,req.socket.remoteAddress,res));
    }
    if(p.startsWith('/api/')){
      const session=accounts.session(req);
      if(!session)fail('请先登录',401);
      res.setHeader('x-ptcg-user',session.user.id);
      if(req.method!=='GET'&&req.headers['x-ptcg-token']!==session.token)fail('会话已失效，请刷新页面',403);
      if(p==='/api/logout'&&req.method==='POST'){
        accounts.logout(session,res);
        return reply(res,200,{ok:true});
      }
      if(p==='/api/change-password'&&req.method==='POST'){
        const input=await body(req);
        await accounts.changePassword(session,input.currentPassword,input.newPassword,req.socket.remoteAddress,res);
        return reply(res,200,{ok:true});
      }
      if(!stores.has(session.user.id))stores.set(session.user.id,createAccountStore(accounts.directory(session.user)));
      return await stores.get(session.user.id).handle(req,res,p);
    }
    if(req.method!=='GET'||!staticFiles[p])fail('页面不存在',404);
    const file=path.join(root,'public',staticFiles[p]);if(!existsSync(file))fail('文件不存在',404);
    const type=p.endsWith('.svg')?'image/svg+xml':p.endsWith('.css')?'text/css':/\.(js|mjs)$/.test(p)?'text/javascript':'text/html';
    res.writeHead(200,{'content-type':type+'; charset=utf-8','cache-control':'no-cache',
      'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://tcg.mik.moe; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'referrer-policy':'no-referrer','x-content-type-options':'nosniff'});res.end(readFileSync(file));
  }catch(e){if(!res.headersSent)reply(res,e.status||500,{error:e.status?e.message:'操作失败，请重试或查看本地服务日志'});else res.end();if(!e.status)console.error(e);}
}
return {handle,close(){for(const store of stores.values())store.close();accounts.close();}};
}
