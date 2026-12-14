export function fail(message, status = 400) { throw Object.assign(new Error(message), {status}); }
export function quantity(value, allowZero = false) {
  if (!Number.isInteger(value) || value < (allowZero ? 0 : 1) || value > 9999) fail('数量必须是 '+(allowZero?'0':'1')+'–9999 的整数');
  return value;
}
export function parseCode(text) {
  if (typeof text !== 'string' || text.length > 100) fail('请输入系列编码和卡号，如 CSM1aC 001');
  const clean = text.normalize('NFKC').trim().replace(/[–—]/g, '-');
  const m = clean.match(/^([a-z0-9.]+(?:-[a-z0-9.]+)*)[\s:_-]+([a-z0-9]+)(?:\s*\/\s*([a-z0-9]+(?:-[a-z0-9]+)*))?$/i);
  if (!m) fail('编码格式：CSM1aC 001、CSM1aC-001/151 或 PROMO 004/30th-P');
  let number = /^\d+$/.test(m[2]) ? m[2].padStart(3,'0') : m[2].toUpperCase();
  // Printed PROMO 004/30th-P is catalogued as 30thP 004 by the source.
  // Normalize before cache lookup/import aggregation so aliases share inventory.
  const set=m[1].toUpperCase(),suffix=(m[3]||'').toUpperCase();
  if((set==='PROMO'&&suffix==='30TH-P')||(['30THP','30TH-P'].includes(set)&&(!suffix||suffix==='30TH-P'||/^\d+$/.test(suffix)))){
    return {setCode:'30thP',number,id:'30THP-'+number};
  }
  // Numeric denominators are set totals; promo suffixes identify the printing.
  if(m[3]&&!/^\d+$/.test(m[3]))number+='/'+m[3].toUpperCase().replace(/^30TH-P$/,'30th-P');
  return {setCode:m[1],number,id:m[1].toUpperCase()+'-'+number.toUpperCase()};
}
export function aggregate(entries) {
  if (!Array.isArray(entries) || entries.length > 500) fail('卡组最多支持 500 个条目');
  const map = new Map();
  for (const e of entries) {
    if (typeof e.id !== 'string' || e.id.length > 100) fail('无效的卡牌编号');
    const count = (map.get(e.id)||0) + quantity(e.quantity);
    quantity(count);map.set(e.id,count);
  }
  return [...map].map(([id,quantity])=>({id,quantity}));
}
// Basic energies have no effect text. Use a closed name list and energy categories.
export function isBasicEnergy(card){
 const name=String(card?.name||'').normalize('NFKC').replace(/\s+/gu,'');
 return /^基本[草火水雷超斗恶钢妖]能量$/.test(name)&&['Basic Energy','Energy','基本能量',''].includes(card?.category||'');
}
// Only ignore presentation whitespace; punctuation, costs and numbers remain significant.
function equivalenceKey(card) {
  const normalize=value=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/gu,''):'';
  if(!card)return null;
  if(isBasicEnergy(card)&&card.language)return JSON.stringify([normalize(card.language),'Basic Energy',normalize(card.name)]);
  if(card.summaryOnly)return null;
  const fields=[card.language,card.category,card.name,card.description].map(normalize);
  return fields.every(Boolean)?JSON.stringify(fields):null;
}
export function compare(entries, collection, cards = []) {
  const catalog=new Map(cards.map(c=>[c.id,c]));
  const remaining=new Map(Object.entries(collection));
  // Reserve all exact versions first, regardless of deck row order.
  const rows=aggregate(entries).map(e=>{
    const owned=collection[e.id]||0;
    remaining.set(e.id,Math.max(owned-e.quantity,0));
    return {...e,owned,missing:Math.max(e.quantity-owned,0)};
  });
  for(const row of rows){
    const key=equivalenceKey(catalog.get(row.id));
    if(row.missing&&comparisonDetailTargets([row],collection,cards).length)row.unverified=true;
    if(!key||!row.missing)continue;
    const substitutes=[];
    for(const [id,available] of remaining){
      if(id===row.id||available<=0||equivalenceKey(catalog.get(id))!==key)continue;
      const used=Math.min(row.missing,available);
      remaining.set(id,available-used);row.owned+=used;row.missing-=used;
      substitutes.push({id,quantity:used});
      if(!row.missing)break;
    }
    if(!row.missing)delete row.unverified;
    if(substitutes.length)row.substitutes=substitutes;
  }
  return rows;
}

// CSV supports quoted fields, escaped quotes and embedded newlines.
function csvRows(text) {
  const rows=[];let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted; }
    else if(c===','&&!quoted){row.push(field);field='';}
    else if(c==='\n'&&!quoted){row.push(field.replace(/\r$/,''));rows.push(row);row=[];field='';}
    else field+=c;
  }
  if(quoted) fail('CSV 引号未闭合');
  if(field||row.length){row.push(field.replace(/\r$/,''));rows.push(row);}
  return rows.filter(r=>r.some(x=>x.trim()));
}
export function parseDeck(text) {
  if(typeof text!=='string'||text.length>100000) fail('导入内容不得超过 100 KB');
  text=text.replace(/^\uFEFF/,'');
  const result=[];
  const isCsv=text.trimStart().split(/\r?\n/,1)[0].includes(',');
  if(isCsv) {
    const rows=csvRows(text);const headers=rows.shift().map(x=>x.trim().toLowerCase());
    const column=(...names)=>names.find(n=>headers.includes(n));
    const setColumn=column('set_code','setcode','系列编码');
    const numberColumn=column('number','cardindex','卡牌编号','卡号');
    const nameColumn=column('name','卡牌名称','卡名');
    const quantityColumn=column('quantity','数量','张数','投入量');
    const averageColumn=column('平均投入量');
    if(!setColumn||!numberColumn||(!quantityColumn&&!averageColumn))fail('CSV 需要系列编码、卡号和数量列；支持 quantity/set_code/number 或 setCode/cardIndex/平均投入量');
    for(const [i,row] of rows.entries()) {
      const v=Object.fromEntries(headers.map((h,n)=>[h,(row[n]||'').trim()]));
      result.push(parseLine(i+2,row.join(','),()=>{
        if(v.language&&!['zh-cn','zh-hans','简中'].includes(v.language.toLowerCase())) fail('仅支持简体中文卡牌');
        let count,warning;
        if(quantityColumn)count=quantity(Number(v[quantityColumn]));
        else {
          count=Number(v[averageColumn]);
          if(!Number.isInteger(count)||count<1)fail('平均投入量不是正整数，无法唯一还原牌表；请添加 quantity 列明确数量，不自动取整');
          quantity(count);
          const distribution=headers.filter(h=>/^携带\d+张卡组数$/.test(h)).filter(h=>v[h]!=='');
          for(const h of distribution)if(!Number.isInteger(Number(v[h]))||Number(v[h])<0)fail('携带数量统计无效');
          const active=distribution.filter(h=>Number(v[h])>0).map(h=>Number(h.match(/^携带(\d+)张/)[1]));
          if(active.length>1||(active.length===1&&active[0]!==count))fail('统计中存在不同投入数量或与平均值不符，请添加 quantity 列指定本套卡组的数量');
          warning='已匹配 · 按整数平均投入量 '+count+' 张';
        }
        return {...parseCode(`${v[setColumn]} ${v[numberColumn]}`),quantity:count,expectedName:nameColumn?v[nameColumn]:'',...(warning?{warning}: {})};
      }));
    }
  } else {
    text.split(/\r?\n/).forEach((raw,i)=>{
      const t=raw.trim();
      if(!t||/^#|^\/\//.test(t)||/^(?:宝可梦|训练家|能量|Pokemon|Trainer|Energy)(?:\s*[:：]\s*\d+|\s*[（(]\d+[)）])?\s*$/i.test(t)||/^\*{2}.+\*{2}$/.test(t)) return;
      result.push(parseLine(i+1,raw,()=>{
        // 4 CSM1aC 001, 4 CSM1aC-001, or mik.moe export: 4 飞天螳螂 CSM1aC 001.
        const m=t.match(/^(\d+)\s+(.+)$/);if(!m) fail('需要：数量 [卡名] 系列编码 卡号');
        let reference=m[2],expectedName='';
        const named=reference.match(/^(.*?)\s+([a-z0-9.]+(?:-[a-z0-9.]+)*)\s+([a-z0-9]+(?:\s*\/\s*[a-z0-9]+(?:-[a-z0-9]+)*)?)$/i);
        if(named){expectedName=named[1];reference=named[2]+' '+named[3];}
        return {...parseCode(reference),quantity:quantity(Number(m[1])),expectedName};
      }));
    });
  }
  if(!result.length) fail('没有可导入的卡牌行');
  if(result.length>100) fail('原型每次最多导入 100 行');
  return result;
}
function parseLine(line,raw,parse) {
  try{return {line,raw,status:'pending',...parse()};}
  catch(e){return {line,raw,status:'error',error:e.message};}
}
export function csvCell(v) {
  let text=String(v??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}

export function groupCollection(cards) {
  const groups=new Map();
  for(const c of cards){const key=(c.setCode||'未分组').toUpperCase();if(!groups.has(key))groups.set(key,{code:c.setCode||'未分组',cards:[]});groups.get(key).cards.push(c);}
  return [...groups.values()].sort((a,b)=>a.code.localeCompare(b.code,'en',{numeric:true})).map(g=>({...g,cards:g.cards.sort((a,b)=>String(a.number).localeCompare(String(b.number),'en',{numeric:true})||a.id.localeCompare(b.id))}));
}

// Chinese product names; unknown codes remain visible instead of guessing.
// References: https://cardboardalpha.com/pokemon-chinese
// https://pikaqian.com/sets https://www.laijika.com/db
const setNames={
  "PROMO": "特典卡",
  "CSM1AC": "横空出世 赫",
  "CSM1BC": "横空出世 苍",
  "CSM1CC": "横空出世 泽",
  "CSM1.5C": "对战精英",
  "CSM2AC": "交相辉映 沐",
  "CSM2BC": "交相辉映 魁",
  "CSM2CC": "交相辉映 唤",
  "CSM2.5C": "炫奇争胜",
  "CSM1DC": "起始卡组 横空出世GX",
  "CSM2DC": "起始卡组 交相辉映GX",
  "CS3DC": "起始卡组 洪荒演武V",
  "CS5DC": "起始卡组 勇魅群星V",
  "CSV1C": "亘古开来",
  "CSV2C": "奇迹启程",
  "CSV3C": "无畏太晶",
  "CSV4C": "嘉奖回合",
  "CSV5C": "黑晶炽诚",
  "CSV6C": "真实玄虚",
  "CSV7C": "利刃猛醒",
  "CSV8C": "璀璨诡幻",
  "CSV9C": "星彩晶璃",
  "CSV9.5C": "太晶盛聚",
  "CSV10C": "共逐荣光",
  "CSV10.5C": "黑雷奔流",
  "CSV10.6C": "白焰迸涌",
  "30THC": "30周年庆典",
  "30THP": "30周年庆典 特典卡",
  "30THDC": "30周年庆典 豪华卡组套装",
  "151C": "收集啦151",
  "CSVE1C": "对战派对 共梦",
  "CSVE2C": "对战派对 耀梦",
  "CSVSC": "对战学院",
  "SVP": "朱＆紫 特典卡",
  "SV-P": "朱＆紫 特典卡",
  "CSVL1C": "启程专题包",
  "CSVL2C": "旅途专题包",
  "CSVNC": "北上乡专题包",
  "CSVH1C": "嗨皮组合 皮卡丘＆皮皮＆草苗龟＆索财灵",
  "CSVH1AC": "嗨皮组合 皮卡丘＆皮皮＆草苗龟＆索财灵 改造包",
  "CSVH1EC": "嗨皮组合 皮卡丘＆皮皮＆草苗龟＆索财灵 嗨皮包",
  "CSVH1PC": "嗨皮组合 皮卡丘＆皮皮＆草苗龟＆索财灵 奖赏包",
  "CSVH2C": "嗨皮组合 路卡利欧＆甲贺忍蛙＆藏玛然特＆獒教父",
  "CSVH2AC": "嗨皮组合 路卡利欧＆甲贺忍蛙＆藏玛然特＆獒教父 改造包",
  "CSVH2EC": "嗨皮组合 路卡利欧＆甲贺忍蛙＆藏玛然特＆獒教父 嗨皮包",
  "CSVH2PC": "嗨皮组合 路卡利欧＆甲贺忍蛙＆藏玛然特＆獒教父 奖赏包",
  "CSVH3C": "嗨皮组合 七夕青鸟＆拉帝欧斯＆烈焰猴＆一家鼠",
  "CSVH3AC": "嗨皮组合 七夕青鸟＆拉帝欧斯＆烈焰猴＆一家鼠 改造包",
  "CSVH3EC": "嗨皮组合 七夕青鸟＆拉帝欧斯＆烈焰猴＆一家鼠 嗨皮包",
  "CSVH3PC": "嗨皮组合 七夕青鸟＆拉帝欧斯＆烈焰猴＆一家鼠 奖赏包",
  "CSVH4C": "嗨皮组合 狙射树枭＆美录梅塔＆故勒顿＆密勒顿",
  "CSVH4AC": "嗨皮组合 狙射树枭＆美录梅塔＆故勒顿＆密勒顿 改造包",
  "CSVH4EC": "嗨皮组合 狙射树枭＆美录梅塔＆故勒顿＆密勒顿 嗨皮包",
  "CSVH4PC": "嗨皮组合 狙射树枭＆美录梅塔＆故勒顿＆密勒顿 奖赏包",
  "CSVH5C": "嗨皮组合 快龙＆超梦＆喷火驼＆来悲粗茶",
  "CSVH5AC": "嗨皮组合 快龙＆超梦＆喷火驼＆来悲粗茶 改造包",
  "CSVH5EC": "嗨皮组合 快龙＆超梦＆喷火驼＆来悲粗茶 嗨皮包",
  "CSVH5PC": "嗨皮组合 快龙＆超梦＆喷火驼＆来悲粗茶 奖赏包",
  "CSVH6C": "嗨皮组合 训练家的宝可梦",
  "CSVH6AC": "嗨皮组合 训练家的宝可梦 改造包",
  "CSVH6EC": "嗨皮组合 训练家的宝可梦 嗨皮包",
  "CSVH6PC": "嗨皮组合 训练家的宝可梦 奖赏包",
  "CBB1C": "宝石包 VOL.1",
  "CBB2C": "宝石包 VOL.2",
  "CBB3C": "宝石包 VOL.3",
  "CBB4C": "宝石包 VOL.4",
  "CBB5C": "宝石包 VOL.5",
  "CBB6C": "宝石包 VOL.6",
  "CBB7C": "宝石包 VOL.7"
};
export function setDisplayName(code,names={}) {
 const key=String(code||'').toUpperCase();
 return setNames[key] || names[key]?.name || '未收录中文名称';
}

export function parsePackEntries(setCode,text) {
  if(typeof text!=='string'||text.length>10000)fail('批量内容最多 10 KB');
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length||lines.length>100)fail('请录入 1–100 行卡号');
  return aggregate(lines.map((line,index)=>{
    const m=line.match(/^([a-z0-9]+(?:\s*\/\s*[a-z0-9]+(?:-[a-z0-9]+)*)?)(?:[\s,，×xX]+(\d+))?$/i);
    if(!m)fail('第 '+(index+1)+' 行格式错误，请填写：卡号 数量');
    return {id:parseCode(setCode+' '+m[1]).id,quantity:quantity(m[2]?Number(m[2]):1)};
  }));
}

// Plan availability coverage, not randomized pack yields or guaranteed copies.
export function purchasePlan(entries,collection,cards,{prices={},mode='types',setNames={}}={}) {
  const missing=compare(entries,collection,cards).filter(r=>r.missing>0);
  const byId=new Map(cards.map(c=>[c.id,c]));
  const groups=new Map();
  missing.forEach((row,index)=>{
    const wanted=byId.get(row.id),key=equivalenceKey(wanted);
    for(const c of cards){
      if(!c.setCode||(c.id!==row.id&&(!key||equivalenceKey(c)!==key)))continue;
      const code=c.setCode.toUpperCase();
      if(!groups.has(code))groups.set(code,{code,label:setDisplayName(c.setCode,setNames),matches:[]});
      const group=groups.get(code);let match=group.matches.find(m=>m.index===index);
      if(!match){match={index,id:row.id,name:wanted?.name||row.id,missing:row.missing,versions:[]};group.matches.push(match);}
      match.versions.push(c.id);
    }
  });
  const candidates=[...groups.values()].sort((a,b)=>a.code.localeCompare(b.code)).map(g=>({...g,price:Number(prices[g.code])>0&&Number.isFinite(Number(prices[g.code]))?Number(prices[g.code]):null}));
  const uncovered=missing.filter((r,i)=>!candidates.some(g=>g.matches.some(m=>m.index===i)));
  const needsPrices=mode==='cost'&&candidates.some(g=>g.price===null);
  if(needsPrices||uncovered.length||!missing.length)return {missing,candidates,selected:[],uncovered,needsPrices,exact:true,totalCost:null};
  let selected,exact=missing.length<=16;
  const cost=g=>mode==='cost'?Math.round(g.price*100):1;
  if(exact){
    const full=(1<<missing.length)-1,dp=new Map([[0,{cost:0,chosen:[]}]]);
    for(let i=0;i<candidates.length;i++){
      const mask=candidates[i].matches.reduce((m,r)=>m|(1<<r.index),0);
      for(const [covered,plan] of [...dp]){
        const next=covered|mask;if(next===covered)continue;
        const value={cost:plan.cost+cost(candidates[i]),chosen:[...plan.chosen,i]},old=dp.get(next);
        if(!old||value.cost<old.cost||(value.cost===old.cost&&value.chosen.length<old.chosen.length))dp.set(next,value);
      }
    }
    selected=dp.get(full).chosen.map(i=>candidates[i]);
  }else{
    const rest=new Set(missing.map((_,i)=>i));selected=[];
    while(rest.size){
      const ranked=candidates.filter(g=>!selected.includes(g)).map(g=>({g,gain:g.matches.filter(m=>rest.has(m.index)).length})).filter(x=>x.gain).sort((a,b)=>b.gain/cost(b.g)-a.gain/cost(a.g)||a.g.code.localeCompare(b.g.code));
      const best=ranked[0].g;selected.push(best);best.matches.forEach(m=>rest.delete(m.index));
    }
  }
  return {missing,candidates,selected,uncovered,needsPrices:false,exact,totalCost:selected.every(g=>g.price!==null)?selected.reduce((n,g)=>n+Math.round(g.price*100),0)/100:null};
}

export function comparisonDetailTargets(entries,collection,cards){
 const byId=new Map(cards.map(c=>[c.id,c])),targets=new Set();
 const incomplete=c=>!isBasicEnergy(c)&&(c.summaryOnly||!c.description);
 for(const e of entries){const wanted=byId.get(e.id);if(!wanted)continue;
  for(const candidate of cards){if(candidate.id===wanted.id||!(collection[candidate.id]>0)||candidate.name!==wanted.name||candidate.category!==wanted.category||candidate.language!==wanted.language)continue;
   for(const c of [wanted,candidate])if(incomplete(c))targets.add(c.id);
  }
 }
 return [...targets];
}
