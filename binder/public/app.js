import {compare,aggregate,csvCell,groupCollection,setDisplayName as catalogSetName,parsePackEntries,quantity,purchasePlan,comparisonDetailTargets,isBasicEnergy} from '/binder/domain.mjs';
import {PRICE_FINISHES,priceDate,formatPrice,pricedQuantities,selectedQuote,valueSummary} from '/binder/prices.mjs';
const $=s=>document.querySelector(s),app=$('#app');
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
let themePreference='system';
try{const saved=localStorage.getItem('ptcg.theme');if(['light','dark','system'].includes(saved))themePreference=saved;}catch{}
function applyTheme(){
  const theme=themePreference==='system'?(systemTheme.matches?'dark':'light'):themePreference;
  document.documentElement.dataset.theme=theme;
  $('#theme-select').value=themePreference;
  $('meta[name="theme-color"]').content=theme==='dark'?'#1E2227':'#F4F4EF';
}
$('#theme-select').addEventListener('change',event=>{
  themePreference=event.target.value;
  try{localStorage.setItem('ptcg.theme',themePreference);}catch{}
  applyTheme();
});
systemTheme.addEventListener('change',()=>{if(themePreference==='system')applyTheme();});
applyTheme();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state={revision:0,cards:[],collection:{},decks:[]},token='',tab='collection',query='',lookup=null,draft=null,dirty=false;
let deckPicker=null;
let currentUser=null,authMode='login',authError='',authNotice='',authUsername='',authBusy=false,accountEpoch=0;
let importText='',importName='导入的卡组',importUrl='',preview=null,categoryPreview=null,statisticsPreview=null,statisticsSearch='',restoreData=null,busy=false,toastTimer,codeInput='',addQuantity='1',renderedTab=null;
let purchaseOpen=false,purchaseMode='types',purchasePrices={};
let markJob={status:'idle'},markTimer=null,markPollCount=0;
let priceBatchJob={status:'idle'},priceBatchTimer=null,priceBatchChoices={},priceBatchRevision=0,priceBatchExpanded=false;

let batchSet='',batchText='',batchPreview=null;
let aiProgress=null,aiServerTime=0;
let aiPreference='',aiMaxChanges='6',aiStatus='idle',aiResult=null,aiError='',aiTimer=null;
let valueQuery='',addValuable=false,addFinishType='other',pricePreview=null;
let composingInput=null;
let collectionGroupState={};

app.addEventListener('toggle',event=>{
  const group=event.target;
  if(group.id==='price-batch-panel'){priceBatchExpanded=group.open;return;}
  if(!group.matches('details[data-collection-group]')||query)return;
  collectionGroupState[group.dataset.collectionGroup]=group.open;
  try{localStorage.setItem('ptcg.collectionGroups.'+currentUser.id,JSON.stringify(collectionGroupState));}catch{}
},true);
const card=id=>state.cards.find(c=>c.id===id);
const owned=id=>state.collection[id]||0;
const setDisplayName=code=>catalogSetName(code,state.setNames);
async function refreshMissingSetNames(){
  if(!state.cards.some(c=>setDisplayName(c.setCode)==='未收录中文名称'))return;
  try{
    const result=await api('/binder/api/set-names-refresh',{});
    if(JSON.stringify(state.setNames||{})!==JSON.stringify(result.names)){
      state.setNames=result.names;
      if(!busy)render();
    }
  }catch{/* Unresolved names are retried on the next page load. */}
}

const basicEnergyMarker='[基本能量自备]';
function deckCollection(assume=false){return assume?{...state.collection,...Object.fromEntries(state.cards.filter(c=>isBasicEnergy(c)).map(c=>[c.id,9999]))}:state.collection;}
const total=entries=>entries.reduce((s,e)=>s+e.quantity,0);
function toast(message,error=false){const node=$('#toast');node.textContent=message;node.classList.toggle('error',error);node.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.hidden=true,error?8000:4000);}
function clearAccount(){
  accountEpoch++;
  currentUser=null;token='';
  authNotice='';
  state={revision:0,cards:[],collection:{},decks:[]};
  clearTimeout(aiTimer);clearTimeout(markTimer);clearTimeout(priceBatchTimer);clearTimeout(toastTimer);
  draft=null;dirty=false;deckPicker=null;lookup=null;preview=null;categoryPreview=null;statisticsPreview=null;
  restoreData=null;batchPreview=null;pricePreview=null;aiResult=null;aiProgress=null;
  aiStatus='idle';aiError='';markJob={status:'idle'};priceBatchJob={status:'idle'};
  priceBatchChoices={};priceBatchExpanded=false;purchaseOpen=false;query='';valueQuery='';statisticsSearch='';
  importText='';importUrl='';importName='导入的卡组';batchSet='';batchText='';
  codeInput='';aiPreference='';aiMaxChanges='6';addQuantity='1';addValuable=false;addFinishType='other';
  collectionGroupState={};purchasePrices={};tab='collection';renderedTab=null;composingInput=null;
  if($('#modal').open)closeModal();
  $('#toast').hidden=true;
}
async function enterAccount(session){
  clearAccount();
  currentUser=session.user;token=session.token;authError='';authUsername='';
  try{
    collectionGroupState=JSON.parse(localStorage.getItem('ptcg.collectionGroups.'+currentUser.id)||'{}');
    purchasePrices=JSON.parse(localStorage.getItem('ptcg.purchasePrices.'+currentUser.id)||'{}');
  }catch{collectionGroupState={};purchasePrices={};}
  try{state=await api('/binder/api/state');}
  catch(error){clearAccount();throw error;}
  try{localStorage.setItem('ptcg.authChanged',String(Date.now()));}catch{}
  if(['decks','import'].includes(location.hash.slice(1)))tab=location.hash.slice(1);
  render();refreshMissingSetNames();pollRegulations();pollPriceBatch();
}
function renderLogin(){
  const register=authMode==='register';
  return `<section class="panel account-login"><h1>${register?'创建账号':'登录卡匣'}</h1>
    <form id="account-login-form"><label>用户名<input name="username" value="${esc(authUsername)}" autocomplete="username" pattern="[A-Za-z0-9_]{3,32}" minlength="3" maxlength="32" required placeholder="3–32位字母、数字或下划线"></label>
    <label>密码<input name="password" type="password" autocomplete="${register?'new-password':'current-password'}" minlength="6" maxlength="128" required></label>
    ${authNotice?`<p class="notice success" role="status">${esc(authNotice)}</p>`:''}
    ${authError?`<p class="error-text" role="alert">${esc(authError)}</p>`:''}
    <button type="submit" class="primary" ${authBusy?'disabled':''}>${authBusy?'正在处理…':register?'注册并登录':'登录'}</button></form>
    <button class="text-button" data-action="auth-mode" ${authBusy?'disabled':''}>${register?'已有账号，去登录':'注册新账号'}</button></section>`;
}
async function api(url,data,method='POST') {
  const epoch=accountEpoch;
  const response=await fetch(url,data===undefined?{}:{method,headers:{'content-type':'application/json','x-ptcg-token':token},body:JSON.stringify(data)});
  if(epoch!==accountEpoch)throw new Error('账号已切换，请重新操作');
  const responseUser=response.headers.get('x-ptcg-user');
  if(responseUser&&responseUser!==currentUser?.id){clearAccount();authError='账号已切换，请重新登录';render();throw new Error(authError);}
  const result=await response.json();
  if(epoch!==accountEpoch)throw new Error('账号已切换，请重新操作');
  if(response.status===401){clearAccount();authError='登录已过期，请重新登录';render();throw new Error(authError);}
  if(!response.ok){if(response.status===409)state=await api('/binder/api/state');throw new Error(result.error||'操作失败');}
  return result;
}
async function action(run){
  if(busy)return;busy=true;document.body.setAttribute('aria-busy','true');
  $('#working').hidden=false;
  const buttons=[...document.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')];buttons.forEach(b=>b.disabled=true);
  try{await run();}catch(e){toast(e.message,true);}finally{busy=false;buttons.forEach(b=>{if(b.isConnected)b.disabled=false;});document.body.removeAttribute('aria-busy');$('#working').hidden=true;render();}
}
function title(kicker,name,description,button=''){return `<div class="page-title"><div><div class="eyebrow">${kicker}</div><h1>${name}</h1><p class="subtitle">${description}</p></div>${button}</div>`;}
function empty(titleText,description,extra=''){return `<div class="empty"><div class="empty-symbol">◫</div><h2>${titleText}</h2><p>${description}</p>${extra}</div>`;}
function art(c,className='card-art'){
  return `<button class="${className}" data-action="detail" data-id="${esc(c.id)}" aria-label="放大${esc(c.name)}卡面"><img src="${esc(c.image)}" alt="${esc(c.name)} 简中卡面" loading="lazy" referrerpolicy="no-referrer"><div class="art-fallback" hidden><span>◫</span>卡面暂不可用</div></button>`;
}
function regulationBadge(c){
 const mark=c?.regulationMark,known=mark===null||/^[A-Z]$/.test(mark||'');
 const label=known?(mark?'卡标 '+mark:'无卡标'):'卡标待核实';
 const checked=c?.regulationCheckedAt?' · 核实于 '+c.regulationCheckedAt.slice(0,10):'';
 return `<span class="regulation-badge ${known?(mark?'has-mark':'unmarked'):'unknown'}" role="img" aria-label="${esc(label)}" title="${esc(label+(known?checked:' · 尚未核实这张卡的实际卡标'))}">${known?(mark?esc(mark):'无卡标'):'待核实'}</span>`;
}
function renderRegulations(){
 const rules=state.standardFormat;if(!rules)return '';
 const known=state.cards.filter(c=>c.regulationMark===null||/^[A-Z]$/.test(c.regulationMark||'')),unmarked=known.filter(c=>c.regulationMark===null).length,pending=state.cards.length-known.length;
 const running=markJob.status==='running';
 return `<section class="panel regulation-panel" id="regulation-panel"><div class="panel-head"><div><h2>${esc(rules.name)} · ${rules.allowedMarks.map(m=>esc(m)).join(' / ')}</h2><p>${esc(rules.region)} · 生效 ${esc(rules.effectiveFrom)} · 规则核实 ${esc(rules.checkedAt)}</p></div><a href="${esc(rules.sourceUrl)}" target="_blank" rel="noreferrer">官方规则 ↗</a></div><p>可用卡标 ${rules.allowedMarks.map(m=>regulationBadge({regulationMark:m})).join(' ')}，以及 8 种基本能量。官方列出的部分旧版训练家卡也可使用。</p><details><summary>查看基本能量及旧版卡牌例外</summary><p>${rules.basicEnergyNames.map(esc).join('、')}</p><p>可使用的旧版训练家卡：${rules.legacyTrainerNames.map(esc).join('、')}。</p>${rules.notes.map(n=>`<p class="hint">${esc(n)}</p>`).join('')}</details><div class="regulation-tools"><span>本地资料库 ${state.cards.length} 种 · 已记录 ${known.length} 种（含无卡标 ${unmarked} 种）· 待核实 ${pending} 种</span><button data-action="refresh-marks" ${running||!pending?'disabled':''}>${running?'正在补全卡标…':'补全所有待核实卡标'}</button>${running?'<button data-action="cancel-marks">停止补全</button>':''}</div>${markJob.total!==undefined?`<div class="mark-progress" role="status"><p>${running?'正在补全':markJob.status==='complete'?'本次补全结束':markJob.status==='cancelled'?'已停止补全':'补全已暂停'}：${markJob.processed} / ${markJob.total} · 成功 ${markJob.updated} · 失败 ${markJob.failed} · 来源未提供 ${markJob.unresolved}${markJob.currentId?' · '+esc(markJob.currentId):''}</p><progress max="${Math.max(1,markJob.total)}" value="${markJob.processed}" aria-label="卡标补全进度"></progress>${markJob.error?`<p class="error-text">${esc(markJob.error)}</p>`:''}${markJob.errors?.length?`<p class="hint">未完成条目（最多显示20项）：${markJob.errors.map(e=>esc(e.id)+'：'+esc(e.error)).join('；')}。再次补全只重试未核实卡牌。</p>`:''}</div>`:''}<p class="hint">按每张卡的实际卡标记录；“无卡标”表示来源已明确未印标记，“待核实”表示资料尚未补全。补全只更新资料，不改变收藏、工艺数量或卡组。</p></section>`;
}
async function pollRegulations(){
 clearTimeout(markTimer);
 try{
  const previous=markJob.status;markJob=await api('/binder/api/regulation-refresh-status',{});markPollCount++;
  if(markJob.status!=='idle'&&(markPollCount%4===0||markJob.status!=='running'))state=await api('/binder/api/state');
  if(!busy){
   if(previous==='running'&&markJob.status!=='running'){render();}
   else {const panel=$('#regulation-panel');if(panel){const open=panel.querySelector('details')?.open;panel.outerHTML=renderRegulations();const details=$('#regulation-panel details');if(details)details.open=!!open;}}
  }
  if(markJob.status==='running')markTimer=setTimeout(pollRegulations,2500);
 }catch(e){markJob={...markJob,status:'error',error:e.message};if(tab==='collection'&&!busy)render();}
}
function finishSelector(attributes,selected='other'){
 return `<label>本次工艺<select ${attributes}>${[['other','未标记／其他工艺'],['ball','球闪'],['masterBall','大师球闪'],['energyHolo','能量闪']].map(([value,label])=>`<option value="${value}" ${value===selected?'selected':''}>${label}</option>`).join('')}</select></label>`;
}
function renderBatchEntry(){
  const ready=batchPreview?.rows.length&&batchPreview.rows.every(r=>r.status==='resolved');
  return `<section class="panel"><div class="panel-head"><div><h2>同一扩展包批量录入</h2><p>系列编码填一次，每行填写卡号和数量，查询后统一加入收藏。</p></div></div><form id="batch-entry-form"><label>扩展包系列编码<input id="batch-set" placeholder="例如 CSV9.5C" value="${esc(batchSet)}" required maxlength="30"></label><label class="batch-lines">卡号 数量（数量省略时为 1）<textarea id="batch-text" rows="4" placeholder="009 2&#10;010 1&#10;015 4" required maxlength="10000">${esc(batchText)}</textarea></label><button class="primary" type="submit">批量查询并预览 →</button><p class="hint">每次最多 100 行；重复卡号会合并。仅查询填写的卡号，首次查询需联网。</p></form>${batchPreview?`<div class="batch-preview">${batchPreview.rows.map(r=>r.status==='resolved'?`<div class="lookup-result">${art(r.card,'batch-art')}<div><h3>${esc(r.card.name)}</h3><div class="code">${esc(r.card.id)}</div>${regulationBadge(r.card)}<p>已拥有 ${owned(r.card.id)} 张</p></div><div class="batch-card-options">${finishSelector('data-batch-finish="'+esc(r.card.id)+'"',r.finish)}<label>本次增加<input type="number" min="1" max="9999" value="${esc(r.quantity)}" data-batch-quantity="${esc(r.card.id)}" aria-label="${esc(r.card.name)}本次增加数量"></label><label class="value-choice"><input type="checkbox" data-batch-value="${esc(r.card.id)}" ${r.valuable?'checked':''}>加入价值卡册</label></div></div>`:`<p class="error-text">${esc(r.raw)}：${esc(r.error||'查询失败')}</p>`).join('')}<div class="batch-confirm"><p class="hint">${ready?'请核对以上卡牌和数量。本次数量会累加到已有收藏。':'有卡牌未查询成功，请修改输入或重新查询；本批尚未加入收藏。'}</p><button class="primary" data-action="confirm-batch" ${ready?'':'disabled'}>确认本批加入收藏 ＋</button></div></div>`:''}</section>`;
}
function renderAIProgress(){
 if(!aiProgress)return '';
 const elapsed=Math.max(0,Math.floor(((aiStatus==='running'?aiServerTime:aiProgress.updatedAt)-aiProgress.startedAt)/1000));
 const silent=Math.max(0,Math.floor((aiServerTime-aiProgress.updatedAt)/1000));
 return `<section class="panel"><h2>生成进度 · ${esc(aiProgress.stage)}</h2><p>已运行 ${Math.floor(elapsed/60)}分${elapsed%60}秒${aiStatus==='running'?' · 每2.5秒更新':''}</p>${aiStatus==='running'&&silent>=20?`<p class="notice">最近 ${silent} 秒没有新的公开事件。CLI可能仍在处理或等待网络；8分钟后自动超时。这不代表已完成，也不能据此判定卡住。</p>`:''}<p class="hint">显示CLI公开事件、响应和校验日志；模型内部推理过程不可见。最新日志在上方。</p><pre class="ai-live-log" role="log" aria-live="off">${[...aiProgress.logs].reverse().map(l=>'['+new Date(l.time).toLocaleTimeString()+'] '+l.message).map(esc).join('\n\n')}</pre></section>`;
}
function substitutionDeckFields(result){
 const {deck,source,assumeBasicEnergy}=result;
 const notes=(assumeBasicEnergy?basicEnergyMarker+'\n':'')+'AI卡组替代：'+source.name+'\n'+deck.guide;
 return {name:deck.name.trim(),notes:notes.slice(0,2000),entries:deck.entries};
}
function hasSavedSubstitution(fields){
 return state.decks.some(d=>d.name===fields.name&&d.notes===fields.notes&&d.entries.length===fields.entries.length&&
  d.entries.every((entry,i)=>entry.id===fields.entries[i].id&&entry.quantity===fields.entries[i].quantity));
}
function renderAISubstitutionResult(result){
 const {deck,source,equivalents,replacements}=result;
 const saved=hasSavedSubstitution(substitutionDeckFields(result));
 const cardLabel=id=>`<strong>${esc(card(id)?.name||id)}</strong><div class="code">${esc(id)}</div>`;
 const changes=total(replacements),matched=total(equivalents);
 const missing=compare(deck.entries,deckCollection(result.assumeBasicEnergy),state.cards).reduce((n,row)=>n+row.missing,0);
 const rows=[...equivalents.map(row=>({...row,reason:'同名同效果版本'})),...replacements];
 return `<section class="panel"><div class="panel-head"><div><h2>${esc(deck.name)}</h2><p>原卡组：${esc(source.name)} · ${source.total} 张 · 同效果版本 ${matched} 张 · ${result.usedAI?'AI替换 '+changes+' 张':'无需调用 AI'}</p></div><span class="badge ${missing?'missing':''}">${missing?'当前还缺 '+missing+' 张':'当前收藏可组齐'}</span></div>
 ${rows.length?`<div class="table-wrap"><table><thead><tr><th>原卡</th><th>换入</th><th>张数</th><th>理由</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${cardLabel(row.fromId)}</td><td>${cardLabel(row.toId)}</td><td>${row.quantity}</td><td>${esc(row.reason)}</td></tr>`).join('')}</tbody></table></div>`:''}
 <h3>替代说明</h3><pre class="ai-guide">${esc(deck.guide)}</pre>
 <details class="ai-deck-details"><summary>查看完整卡组（${source.total} 张）</summary>${deckRows(deck.entries,false,result.assumeBasicEnergy)}</details>
 <div class="row ai-substitute-actions"><button class="primary" data-action="ai-save-substitute" ${saved?'disabled':''}>${saved?'已保存为新卡组':'保存为新卡组'}</button><button data-action="ai-download">下载替代方案（TXT）</button></div></section>`;
}
function renderAI(){
 const running=aiStatus==='running';
 let result='';
 if(aiResult?.mode==='substitute')result=renderAISubstitutionResult(aiResult);
 else if(aiResult)result=`<section class="panel"><h2>组卡建议</h2><p>${esc(aiResult.explanation)}</p><p class="hint">生成时库存版本 ${aiResult.inventoryRevision} · ${esc(aiResult.generatedAt)}。以下缺牌按当前收藏重新计算。</p><button data-action="ai-download">下载完整玩法文档（TXT）</button></section>`+['baseline','upgrade'].map(kind=>{const d=aiResult[kind];return `<section class="panel"><h2>${kind==='baseline'?'现有牌基础版':'少量换牌强化版'} · ${esc(d.name)}</h2>${kind==='upgrade'?`<p>相对基础版替换 ${aiResult.changes} 张</p>`:''}${deckRows(d.entries,false,aiResult.assumeBasicEnergy===true)}<h3>推荐玩法</h3><pre class="ai-guide">${esc(d.guide)}</pre><button data-action="ai-use" data-kind="${kind}">载入卡组编辑器，检查后保存</button></section>`;}).join('');
 return title('AI DECK BUILDER','AI组卡','从收藏构建新牌组，查看 AI 生成进度和结果。')+`<section class="panel"><div class="panel-head"><h2>从收藏组卡</h2></div><p class="notice">生成需联网并使用已登录Codex账号额度。会发送收藏数量、卡牌效果及偏好。基础牌组仅使用现有收藏，强化版最多换入指定张数；基本能量默认自备，不受库存限制；强化版保持基本能量配置不变，基本能量不列入补购清单。候选限本机已有完整资料的卡牌，未持有的新卡可先查询加入资料库。结果不自动保存或改变库存，赛事合法性需自行核实。</p><label>偏好与打法<textarea id="ai-preference" maxlength="2000" rows="3" placeholder="例如：新手易上手，优先使用多龙巴鲁托，兼顾稳定性">${esc(aiPreference)}</textarea></label><label>强化方案最多替换张数<input id="ai-max-changes" type="number" min="1" max="15" value="${esc(aiMaxChanges)}"></label><button class="primary" data-action="ai-generate" ${running?'disabled':''}>生成牌组与玩法</button></section>`+
  (running?'<section class="panel row" role="status"><span>正在生成，可能需要数分钟…</span><button data-action="ai-cancel">取消生成</button></section>':'')+
  (aiError?`<p class="error-text">${esc(aiError)}</p>`:'')+renderAIProgress()+result;
}
async function startAI(options){
 await api('/binder/api/ai-deck',options);
 aiStatus='running';aiProgress=null;aiError='';
 clearTimeout(aiTimer);aiTimer=setTimeout(pollAI,1000);
}
async function pollAI(){
 const wasRunning=aiStatus==='running';
 try{
  const job=await api('/binder/api/ai-deck-status',{});
  if(job.result?.mode==='substitute'&&job.result.generatedAt!==aiResult?.generatedAt){
   state=await api('/binder/api/state');
  }
  aiStatus=job.status;aiProgress=job.progress||null;aiServerTime=job.serverTime||Date.now();aiError=job.error||'';
  if(job.result)aiResult=job.result;
  if(aiStatus==='running')aiTimer=setTimeout(pollAI,2500);
 }catch(e){aiError=e.message;aiStatus='error';}
 finally{if(tab==='ai'||(tab==='decks'&&wasRunning!==(aiStatus==='running')))render();}
}
async function ensureComparisonDetails(entries){
 const ids=comparisonDetailTargets(entries,state.collection,state.cards);if(!ids.length)return;
 let failed=0;
 for(const id of ids){const c=card(id);try{await api('/binder/api/lookup',{code:c.setCode+' '+c.number});}catch{failed++;}}
 state=await api('/binder/api/state');
 if(failed)toast(`${failed} 张对比资料未补全，标记为待核实；可稍后点击补全资料重试`,true);
}
function finishMarks(c){
 const counts={energyHolo:0,...(state.collectionFinishes?.[c.id]||{ball:0,masterBall:0})},marks=state.collectionMarks?.[c.id]||{};
 const pending=[marks.ball?'球闪':'',marks.masterBall?'大师球闪':''].filter(Boolean);
 return `<div class="finish-marks" role="group" aria-label="${esc(c.name)}工艺数量"><button class="finish-mark ball ${counts.ball?'marked':''}" data-action="edit-finishes" data-id="${esc(c.id)}" title="调整工艺数量">球闪 ${counts.ball} 张</button><button class="finish-mark master ${counts.masterBall?'marked':''}" data-action="edit-finishes" data-id="${esc(c.id)}" title="调整工艺数量">大师球闪 ${counts.masterBall} 张</button><button class="finish-mark energy ${counts.energyHolo?'marked':''}" data-action="edit-finishes" data-id="${esc(c.id)}" title="调整工艺数量">能量闪 ${counts.energyHolo} 张</button></div><p class="finish-summary">未标记／其他 ${owned(c.id)-counts.ball-counts.masterBall-counts.energyHolo} 张 · <button class="text-button" data-action="edit-finishes" data-id="${esc(c.id)}">调整数量</button></p>${pending.length?`<p class="finish-pending">旧${esc(pending.join('、'))}标记：数量待补</p>`:''}`;
}
function editFinishes(id){
 const c=card(id);if(!c||!owned(id))return;
 const counts={energyHolo:0,...(state.collectionFinishes?.[id]||{ball:0,masterBall:0})},marks=state.collectionMarks?.[id]||{};
 openModal(`<div class="modal-head"><h2>调整工艺数量</h2><button data-action="close-modal" aria-label="关闭">×</button></div><p>${esc(c.name)} · <span class="code">${esc(c.id)}</span></p><p>持有总数 ${owned(id)} 张。球闪、大师球闪和能量闪包含在总数中，三者合计不能超过总数。</p>${marks.ball||marks.masterBall?'<p class="notice">原有工艺标记未记录张数，请核对全部收藏后填写实际数量。保存后将以本次填写的数量为准。</p>':''}<form id="finish-count-form" data-id="${esc(id)}" data-revision="${state.revision}"><div class="finish-count-fields"><label>球闪（张）<input name="ball" type="number" min="0" max="${owned(id)}" step="1" value="${counts.ball}" required></label><label>大师球闪（张）<input name="masterBall" type="number" min="0" max="${owned(id)}" step="1" value="${counts.masterBall}" required></label><label>能量闪（张）<input name="energyHolo" type="number" min="0" max="${owned(id)}" step="1" value="${counts.energyHolo}" required></label></div><p class="hint">未分配到这三种工艺的卡牌归为“未标记／其他”。调整工艺不增加或减少总库存。</p><div class="editor-actions"><button type="button" data-action="close-modal">取消</button><button type="submit" class="primary">保存工艺数量</button></div></form>`);
}
const inValueAlbum=id=>(state.valueCards||[]).includes(id);
function valueAlbumButton(c){return `<button class="value-album-button ${inValueAlbum(c.id)?'selected':''}" data-action="toggle-value" data-id="${esc(c.id)}" aria-pressed="${inValueAlbum(c.id)}">${inValueAlbum(c.id)?'已入价值卡册 · 移出':'加入价值卡册'}</button>`;}
const quoteSource=q=>q.source==='laijika-jihuanshe'?'集换价 · 来集卡转引快照':q.source==='jihuanshe-manual'?'集换社 · 手动记录':'手动参考价';
function valuePriceRows(c){
 const quantities=pricedQuantities(c.id,state),slots=state.valuePrices?.[c.id]||{};
 return `<div class="value-prices">${Object.entries(PRICE_FINISHES).filter(([finish])=>quantities[finish]>0||slots[finish]).map(([finish,label])=>{
  const slot=slots[finish],quote=selectedQuote(slot);
  return `<div class="value-price-row"><div><span>${esc(label)} · ${quantities[finish]} 张</span><strong>${quote?formatPrice(quote.amountCents)+' / 张':'未标价'}</strong>${quote?`<small>${esc(quote.asOf)} · ${esc(quoteSource(quote))}${quote.sourceUrl?` · <a href="${esc(quote.sourceUrl)}" target="_blank" rel="noreferrer">来源 ↗</a>`:''}</small>${quote.notes?`<small>${esc(quote.notes)}</small>`:''}${slot.manual&&slot.market?`<small>转引参考 ${formatPrice(slot.market.amountCents)}（${esc(slot.market.asOf)}），当前按手填价合计</small>`:''}`:''}</div><button class="text-button" data-action="edit-value-price" data-id="${esc(c.id)}" data-finish="${finish}">${quote?'修改':'标价'}</button></div>`;
 }).join('')}<button data-action="lookup-market" data-id="${esc(c.id)}">查集换价（公开转引）</button></div>`;
}
function editValuePrice(id,finish){
 const c=card(id);if(!c)return;
 const quantities=pricedQuantities(id,state);finish=finish||Object.keys(quantities).find(f=>quantities[f]>0)||'other';
 const slot=state.valuePrices?.[id]?.[finish],quote=slot?.manual;
 openModal(`<div class="modal-head"><h2>记录单张参考价</h2><button data-action="close-modal" aria-label="关闭">×</button></div><p>${esc(c.name)} · <span class="code">${esc(c.id)}</span></p><form id="value-price-form" data-id="${esc(id)}" data-revision="${state.revision}"><div class="price-fields"><label>工艺<select id="price-edit-finish" data-id="${esc(id)}" name="finish">${Object.entries(PRICE_FINISHES).map(([f,label])=>`<option value="${f}" ${f===finish?'selected':''}>${esc(label)}（${quantities[f]} 张）</option>`).join('')}</select></label><label>每张价格（人民币元）<input name="amount" type="number" min="0" max="1000000" step="0.01" value="${quote?(quote.amountCents/100).toFixed(2):''}" placeholder="未填写" required></label><label>价格日期<input name="asOf" type="date" value="${esc(quote?.asOf||priceDate())}" required></label><label>来源<select name="source"><option value="manual" ${quote?.source==='manual'?'selected':''}>手动参考价</option><option value="jihuanshe-manual" ${quote?.source==='jihuanshe-manual'?'selected':''}>集换社（手动记录）</option></select></label><label class="wide">来源链接（可选）<input name="sourceUrl" type="url" maxlength="2000" value="${esc(quote?.sourceUrl||'')}" placeholder="https://…"></label><label class="wide">品相或备注（可选）<textarea name="notes" maxlength="500" rows="2" placeholder="例如：裸卡、美品；据集换社页面手动记录">${esc(quote?.notes||'')}</textarea></label></div><p class="hint">手填价格优先用于合计；查价不会覆盖手填价。留空不等于零元，请填写金额或删除已有价格。工艺切换会载入该工艺的记录。</p>${slot?.market?`<p class="hint">公开转引参考价：${formatPrice(slot.market.amountCents)} · 价格日 ${esc(slot.market.asOf)}。<a href="${esc(slot.market.sourceUrl)}" target="_blank" rel="noreferrer">核对来源 ↗</a></p>`:''}<div class="editor-actions">${quote||slot?.market?`<button type="button" class="danger" data-action="delete-value-price" data-id="${esc(id)}" data-finish="${finish}" data-mode="${quote?'manual':'market'}">删除${quote?'手填价':'转引价'}</button>`:'<button type="button" data-action="close-modal">取消</button>'}<button type="submit" class="primary">保存价格</button></div></form>`);
}
function showMarketPrices(id,preview){
 pricePreview={id,...preview,revision:state.revision};const c=card(id);
 openModal(`<div class="modal-head"><h2>核对集换价版本</h2><button data-action="close-modal" aria-label="关闭">×</button></div><p>${esc(c.name)} · <span class="code">${esc(c.id)}</span></p><p class="notice">${esc(preview.note)}</p><p class="hint">来源快照：${esc(preview.snapshotAt.slice(0,10))}；各卡价格日期见下方。只按相同语言、编号和名称查找候选，不使用同效果的其他编号报价。</p>${preview.candidates.length?preview.candidates.map(candidate=>`<div class="market-candidate"><strong>${esc(candidate.name)} · ${esc(candidate.rarity)}</strong><p class="code">${esc(candidate.number)} · ${esc(candidate.setName)}</p><p>来源工艺：${esc(candidate.sourceFinish)} · ${candidate.quote?formatPrice(candidate.quote.amountCents)+' / 张':'暂无集换价'}</p>${candidate.quote?`<p class="hint">价格日 ${esc(candidate.quote.asOf)} · <a href="${esc(candidate.quote.sourceUrl)}" target="_blank" rel="noreferrer">打开来源核对 ↗</a></p>`:''}<label>保存到本地工艺<select data-market-finish="${esc(candidate.key)}" ${candidate.suggestedFinish?'disabled':''}>${!candidate.suggestedFinish?'<option value="">请选择并核实工艺…</option>':''}${Object.entries(PRICE_FINISHES).map(([f,label])=>`<option value="${f}" ${candidate.suggestedFinish===f?'selected':''}>${esc(label)}</option>`).join('')}</select></label>${!candidate.suggestedFinish?'<p class="hint">来源工艺无法自动对应。请先核对卡图、闪面和品相，再选择；不会自动把“闪”算作能量闪。</p>':''}<button class="primary" data-action="save-market-price" data-id="${esc(id)}" data-key="${esc(candidate.key)}" ${candidate.quote?'':'disabled'}>确认版本并保存参考价</button></div>`).join(''):'<p class="notice">未找到编号、语言及名称均一致的候选。可先手动标价，不会用其他版本补价。</p>'}<div class="editor-actions"><button data-action="edit-value-price" data-id="${esc(id)}">手动标价</button><button data-action="lookup-market" data-id="${esc(id)}" data-refresh="true">重新读取公开快照</button></div>`);
}
const priceBatchRowKey=r=>r.id+'|'+r.finish;
function initializeBatchChoices(){priceBatchChoices=Object.fromEntries((priceBatchJob.rows||[]).filter(r=>r.status==='ready').map(r=>[priceBatchRowKey(r),r.selectedKey]));priceBatchRevision=state.revision;}
function renderPriceBatch(){
 if(priceBatchJob.status==='idle')return '';
 const j=priceBatchJob,running=j.status==='running',counts=j.counts||{},selected=Object.values(priceBatchChoices).filter(Boolean).length;
 const labels={pending:'等待查询',ready:'唯一匹配',review:'需核对',unmatched:'未匹配',no_price:'暂无报价',failed:'查询失败',updated:'已更新',skipped:'已跳过'};
 return `<details class="panel price-batch-panel" id="price-batch-panel" ${priceBatchExpanded?'open':''}><summary class="price-batch-summary"><div><h2>${j.mode==='auto'?'一键自动更新价格':'批量查价'} · ${running?esc(j.stage):j.status==='complete'?'完成':j.status==='cancelled'?'已停止':'部分未完成'}</h2><p>已查询 ${j.processed} / ${j.total} 种${j.currentId?' · '+esc(j.currentId):''}</p></div><span class="price-batch-toggle"><span class="price-batch-expand">展开详情 ＋</span><span class="price-batch-collapse">收起详情 −</span></span></summary><div class="price-batch-content">${running?'<p><button data-action="cancel-price-batch">停止本次查询</button></p>':''}<progress max="${Math.max(1,j.total)}" value="${j.processed}" aria-label="批量查价进度"></progress><p class="hint">可保存 ${counts.ready||0} 项 · 已更新 ${counts.updated||0} 项 · 需核对 ${counts.review||0} 项 · 未匹配 ${counts.unmatched||0} 项 · 缺价 ${counts.no_price||0} 项 · 失败 ${counts.failed||0} 项 · 跳过 ${counts.skipped||0} 项</p>${j.error?`<p class="error-text">${esc(j.error)}</p>`:''}<p class="hint">仅处理价值卡册中已持有的工艺。手填价优先，较新参考价会保留；每条记录显示原始价格日，仍为公开转引快照。</p><div class="table-wrap price-batch-table"><table><thead><tr><th>卡牌 / 工艺</th><th>结果</th><th>参考价 / 版本选择</th></tr></thead><tbody>${(j.rows||[]).map(row=>{
  const choice=priceBatchChoices[priceBatchRowKey(row)]||'',key=choice||row.selectedKey||row.savedKey,candidate=row.candidates.find(c=>c.key===key),editable=!running&&row.status!=='updated'&&row.status!=='skipped';
  return `<tr><td><strong>${esc(row.name)}</strong><div class="code">${esc(row.id)}</div><small>${esc(PRICE_FINISHES[row.finish])} · ${row.quantity} 张</small></td><td>${esc(labels[row.status]||row.status)}<p class="hint">${esc(row.reason)}</p></td><td>${editable&&row.candidates.length?`<select data-batch-price-choice="${esc(priceBatchRowKey(row))}" aria-label="${esc(row.name)}${esc(PRICE_FINISHES[row.finish])}参考价版本"><option value="">暂不保存此项</option>${row.candidates.map(c=>`<option value="${esc(c.key)}" ${choice===c.key?'selected':''} ${c.quote?'':'disabled'}>${esc(c.sourceFinish)} · ${esc(c.rarity)} · ${c.quote?formatPrice(c.quote.amountCents)+' · '+esc(c.quote.asOf):'暂无报价'}</option>`).join('')}</select>`:candidate?.quote?`<strong>${formatPrice(candidate.quote.amountCents)} / 张</strong>`:'—'}${candidate?.quote?`<p class="hint">价格日 ${esc(candidate.quote.asOf)} · 快照 ${esc(candidate.quote.snapshotAt.slice(0,10))}<br><a href="${esc(candidate.quote.sourceUrl)}" target="_blank" rel="noreferrer">${esc(candidate.sourceFinish)} · 核对来源 ↗</a></p>`:''}${editable&&row.candidates.some(c=>!c.suggestedFinish)?'<p class="hint">来源工艺不明的版本，请核对后再选择。</p>':''}</td></tr>`;
 }).join('')}</tbody></table></div>${!running?`<div class="editor-actions"><p class="hint">可直接保存唯一匹配项；待核对项可选择版本后一起保存。失败或缺价项保留原价。</p><button id="save-price-batch" class="primary" data-action="apply-price-batch" ${selected?'':'disabled'}>确认保存所选参考价（${selected} 项）</button></div>`:''}</div></details>`;
}
async function pollPriceBatch(){
 clearTimeout(priceBatchTimer);
 try{
  const old=priceBatchJob;priceBatchJob=await api('/binder/api/value-prices-batch-status',{});if(old.id!==priceBatchJob.id)priceBatchExpanded=false;
  const completed=priceBatchJob.status!=='running'&&priceBatchJob.status!=='idle';
  if(completed&&(old.id!==priceBatchJob.id||old.status==='running')){state=await api('/binder/api/state');initializeBatchChoices();}
  if(!busy){if(completed&&old.status==='running'){render();}else{const panel=$('#price-batch-panel');if(panel)panel.outerHTML=renderPriceBatch();else if(tab==='value'&&priceBatchJob.status!=='idle')render();}}
  if(priceBatchJob.status==='running')priceBatchTimer=setTimeout(pollPriceBatch,2000);
 }catch(e){toast(e.message,true);priceBatchTimer=setTimeout(pollPriceBatch,5000);}
}
function renderValueAlbum(){
 const all=state.cards.filter(c=>owned(c.id)>0&&inValueAlbum(c.id));
 const visible=all.filter(c=>(c.name+' '+c.id).toLowerCase().includes(valueQuery.toLowerCase()));
 const valuation=valueSummary(all.map(c=>c.id),state);
 return title('VALUE ALBUM','价值卡册','为你珍视的高价值卡单独留册；与收藏共用库存，移出卡册不会删除收藏。')+`<section class="panel value-valuation"><div><span>已标价部分参考合计</span><strong>${formatPrice(valuation.amountCents)}</strong><p>${valuation.priced} / ${valuation.total} 张已标价 · ${valuation.unpriced} 张未标价</p></div><p class="hint">按实际工艺张数分别计算；未标价不当作零元。手填价优先。公开转引的集换价是带日期的历史快照，价格不代表承诺成交或收购金额。</p></section>${renderPriceBatch()}<div class="toolbar"><h2>${all.length} 种珍藏</h2><div class="row value-batch-actions"><button data-action="start-price-batch" data-mode="preview" ${!all.length||priceBatchJob.status==='running'?'disabled':''}>批量查价</button><button class="primary" data-action="start-price-batch" data-mode="auto" ${!all.length||priceBatchJob.status==='running'?'disabled':''}>一键自动更新价格</button></div><input id="value-search" aria-label="搜索价值卡册" placeholder="搜索名称或编码…" value="${esc(valueQuery)}"></div>`+(visible.length?groupCollection(visible).map(g=>`<section class="value-group"><h2>${esc(setDisplayName(g.code))} <span class="code">${esc(g.code)}</span></h2><div class="cards">${g.cards.map(c=>`<article class="card">${art(c)}<h3>${esc(c.name)}</h3><div class="code">${esc(c.id)}</div>${regulationBadge(c)}${finishMarks(c)}<p class="hint">收藏中持有 ${owned(c.id)} 张</p>${valuePriceRows(c)}${valueAlbumButton(c)}</article>`).join('')}</div></section>`).join(''):empty(valueQuery?'没有匹配的价值卡':'价值卡册等待你的第一张珍藏',valueQuery?'试试其他名称或编码。':'添加卡牌时勾选“加入价值卡册”，或在我的收藏中点击“加入价值卡册”。'));
}
function renderCollection(){
  const collectionCards=state.cards.filter(c=>owned(c.id)>0);
  const visible=collectionCards.filter(c=>(c.name+' '+c.id).toLowerCase().includes(query.toLowerCase()));
  return title('YOUR COLLECTION','每一张，都有它的位置。','登记已有卡牌，慢慢填满属于你的简中卡册。',`<button class="primary" data-action="focus-code">＋ 录入卡牌</button>`)+
    `<div class="stats"><div class="stat"><div><div class="stat-label">收藏总张数</div><strong>${Object.values(state.collection).reduce((a,b)=>a+b,0)}</strong><small>张</small></div><span class="stat-mark">◈</span></div><div class="stat"><div><div class="stat-label">不同卡牌</div><strong>${collectionCards.length}</strong><small>种</small></div><span class="stat-mark">▦</span></div><div class="stat"><div><div class="stat-label">已保存卡组</div><strong>${state.decks.length}</strong><small>套</small></div><span class="stat-mark">▤</span></div></div>`+
    `<section class="panel"><div class="panel-head"><div><h2>从一个编码开始</h2><p>核对卡面后，再把它加入收藏。</p></div><span class="badge">仅简体中文</span></div><form id="lookup-form" class="record"><label>系列编码 + 卡号<input id="code-input" name="code" placeholder="例如 CSM1aC 001" value="${esc(codeInput)}" required autocomplete="off" maxlength="100"></label><button class="primary" type="submit">查询卡牌 →</button></form><p class="hint">支持 CSM1aC 001、CSM1aC-001、CSM1aC 001/151、PROMO 004/30th-P。特典卡请保留完整编号；30周年特典也支持 30thP 004，两种写法计入同一库存。收藏按系列与卡号区分；同编号可分别记录球闪、大师球闪和能量闪张数。</p>${lookup?`<div class="lookup-result"><img src="${esc(lookup.card.image)}" alt="${esc(lookup.card.name)}"><div><h3>${esc(lookup.card.name)}</h3><div class="code">${esc(lookup.card.setCode)} · ${esc(lookup.card.number)} · 简中</div>${regulationBadge(lookup.card)}<p>已拥有 ${owned(lookup.card.id)} 张</p></div><div class="add-controls">${finishSelector('id="add-finish"',addFinishType)}<label>本次增加<input id="add-quantity" type="number" min="1" max="9999" value="${esc(addQuantity)}" required></label><label class="value-choice"><input id="add-valuable" type="checkbox" ${addValuable?'checked':''}>加入价值卡册</label><button class="primary" data-action="confirm-add">确认加入收藏 ＋</button></div></div>`:''}</section>`+
    renderBatchEntry()+renderRegulations()+`<div class="toolbar"><h2>我的收藏 <span class="count-label">${visible.length} 种</span></h2><input id="collection-search" aria-label="搜索收藏" placeholder="搜索名称或编码…" value="${esc(query)}"></div>`+
    (visible.length?groupCollection(visible).map(group=>`<details class="collection-group" data-collection-group="${esc(group.code.toUpperCase())}" ${query||collectionGroupState[group.code.toUpperCase()]!==false?'open':''}><summary><span class="group-title">${esc(setDisplayName(group.code))}<span class="code">${esc(group.code)}</span></span><span class="muted">${group.cards.length} 种 · ${group.cards.reduce((sum,c)=>sum+owned(c.id),0)} 张</span></summary><div class="cards">${group.cards.map(c=>`<article class="card">${art(c)}<h3>${esc(c.name)}</h3><div class="code">${esc(c.setCode)} · ${esc(c.number)}</div>${regulationBadge(c)}${finishMarks(c)}${valueAlbumButton(c)}<div class="card-bottom"><span class="badge">${esc(c.rarity||'简中')}</span><div class="stepper"><button data-action="minus" data-id="${esc(c.id)}" aria-label="减少一张${esc(c.name)}">−</button><span>${owned(c.id)}</span><button data-action="plus" data-id="${esc(c.id)}" aria-label="增加一张${esc(c.name)}（未标记工艺）" title="增加一张未标记工艺的卡牌">＋</button></div></div></article>`).join('')}</div></details>`).join(''):
      empty(query?'没有找到这张卡':'你的收藏，从第一张开始',query?'试试卡牌名称或完整系列编码。':'输入手中卡牌底部的系列编码和卡号，查询并核对卡面后登记。',!query?`<div class="chips"><button data-action="sample" data-code="CSM1aC 001">试查：CSM1aC 001</button><button data-action="sample" data-code="CSM1aC 002">试查：CSM1aC 002</button></div>`:''));
}
function deckRows(entries,editable=true,assumeBasic=draft?.notes?.includes(basicEnergyMarker)){
  const rows=compare(entries,deckCollection(assumeBasic),state.cards);
  return `<div class="table-wrap"><table><thead><tr><th>卡牌</th><th>需求</th><th>持有</th><th>缺少</th>${editable?'<th></th>':''}</tr></thead><tbody>${rows.map(e=>{const c=card(e.id);return `<tr><td><div class="card-cell"><button class="text-button" data-action="detail" data-id="${esc(e.id)}"><img class="thumb" src="${esc(c?.image||'')}" alt="${esc(c?.name||e.id)}" loading="lazy"></button><div><strong>${esc(c?.name||e.id)}</strong><div class="card-meta"><span class="code">${esc(e.id)}</span>${regulationBadge(c)}</div></div></div></td><td>${editable?`<input type="number" min="1" max="9999" value="${e.quantity}" data-entry="${esc(e.id)}" aria-label="${esc(c?.name)}需求数量">`:e.quantity}</td><td>${assumeBasic&&isBasicEnergy(c)?'默认自备':e.owned}${e.substitutes?.length?`<div class="hint">含其他版本：${e.substitutes.map(v=>`${esc(v.id)} × ${v.quantity}`).join("；")}</div>`:""}</td><td class="${e.missing?'missing-number':'good'}">${e.unverified?'待核实（最多 '+e.missing+'）':(e.missing||'齐全')}</td>${editable?`<td><button class="mini" data-action="remove-entry" data-id="${esc(e.id)}" aria-label="移除${esc(c?.name)}">移除</button></td>`:''}</tr>`;}).join('')}</tbody></table></div>`;
}
function renderPurchasePlan(){
  const plan=purchasePlan(draft.entries,deckCollection(draft.notes?.includes(basicEnergyMarker)),state.cards,{prices:purchasePrices,mode:purchaseMode,setNames:state.setNames});
  if(!plan.missing.length)return '<section class="panel"><h2>购买推荐</h2><p>当前卡组已齐全，无需补牌。</p></section>';
  const formatMatches=g=>g.matches.map(m=>`${esc(m.name)}（缺 ${m.missing} 张）<span class="code">${m.versions.map(esc).join(' / ')}</span>`).join('<br>');
  return `<section class="panel purchase-plan"><div class="panel-head"><div><h2>缺牌购买推荐</h2><p>缺 ${plan.missing.length} 种、${plan.missing.reduce((n,r)=>n+r.missing,0)} 张 · 已知 ${plan.candidates.length} 个来源系列</p></div><select id="purchase-mode" aria-label="购买优化目标"><option value="types" ${purchaseMode==='types'?'selected':''}>最少商品系列</option><option value="cost" ${purchaseMode==='cost'?'selected':''}>最低覆盖成本</option></select></div>${plan.missing.some(r=>r.unverified)?'<p class="error-text">有同名卡效果资料不完整，以下缺牌和覆盖方案待核实，请先补全资料。</p>':''}<p class="notice">这是“购买来源覆盖方案”：已计入名称、类别、效果一致的其他编号；优先扣除已持有的同效果卡。仅使用本机已查询的卡牌版本，尚未核实全部商品封入表。随机卡包不保证抽到目标卡；预组未核实固定配比，因此不估算购买包数。缺牌数量仅作参考。</p>${plan.needsPrices?'<p class="error-text">请为下方所有候选系列填写单份价格，再计算最低覆盖成本。</p>':''}${plan.uncovered.length?`<p class="error-text">以下卡牌缺少来源资料：${plan.uncovered.map(r=>esc(r.id)).join('、')}。请先查询资料，暂不生成完整方案。</p>`:''}${plan.selected.length?`<h3>${plan.exact?'最优覆盖组合':'优先覆盖组合（近似计算）'}</h3><p>选择 ${plan.selected.length} 个系列${plan.totalCost!==null?' · 各买一份的价格合计 ¥'+plan.totalCost.toFixed(2):''}。${purchaseMode==='cost'?'按填写价格计算各买一份的最低覆盖成本，不代表补齐成本。':'在当前已知来源中尽量减少不同商品系列。'}${plan.exact?'':'缺牌超过16种，使用贪心近似，不保证全局最优。'}</p><ol>${plan.selected.map(g=>`<li><strong>${esc(g.label)} <span class="code">${esc(g.code)}</span></strong><p>${formatMatches(g)}</p></li>`).join('')}</ol>`:''}<details open><summary>全部候选来源与价格（${plan.candidates.length} 个）</summary><p class="hint">价格按一个可购买单位填写，例如一包或一盒；同次比较请保持口径一致。这里只比较各买一份的覆盖成本。</p>${plan.candidates.map(g=>`<div class="purchase-candidate"><div><strong>${esc(g.label)} <span class="code">${esc(g.code)}</span></strong><p>${formatMatches(g)}</p></div><label>单份价格（元）<input type="number" min="0.01" step="0.01" data-purchase-price="${esc(g.code)}" value="${esc(purchasePrices[g.code]||'')}" placeholder="未填写"></label></div>`).join('')}</details><p class="hint">同名同效果的已知版本纳入来源选择；未查询版本可能还有其他购买来源。价格保存在此浏览器，推荐会随库存和卡组变化重新计算。</p></section>`;
}
function renderAISubstituteButton(deck,compact=false){
  const size=deck?total(deck.entries):0;
  const disabled=!deck||size<1||size>60||aiStatus==='running';
  let hint='使用已保存的牌表生成替代方案';
  if(!deck)hint='请先保存卡组';
  else if(size<1||size>60)hint='AI卡组替代支持 1–60 张卡牌';
  else if(aiStatus==='running')hint='已有 AI 组卡任务正在运行';
  const label=deck?'为'+deck.name+'生成AI卡组替代方案':'AI卡组替代';
  return `<button type="button" ${compact?'class="deck-substitute"':''} data-action="ai-substitute" data-id="${esc(deck?.id)}" aria-label="${esc(label)}" title="${esc(hint)}" ${disabled?'disabled':''}>AI卡组替代</button>`;
}
function editor(){
  if(!draft)return empty('为下一场对战，留下一套构筑','新建卡组，或导入你想组建的牌表。卡组不会占用收藏数量。','<div class="chips"><button class="primary" data-action="new-deck">＋ 新建卡组</button><button data-action="go-import">导入牌表 ↗</button></div>');
  const rows=compare(draft.entries,deckCollection(draft.notes?.includes(basicEnergyMarker)),state.cards),missing=rows.reduce((s,r)=>s+r.missing,0);
  const savedDeck=state.decks.find(d=>d.id===draft.id);
  return `<section class="panel"><div class="panel-head"><h2>${draft.id?'编辑卡组':'新建卡组'}</h2><span class="badge">${dirty?'未保存':'已保存'}</span></div><div class="editor-fields"><label>卡组名称<input id="deck-name" value="${esc(draft.name)}" placeholder="给这套构筑起个名字" maxlength="80"></label><label>备注<textarea id="deck-notes" rows="2" placeholder="打法、调整思路或收藏计划…" maxlength="2000">${esc(draft.notes)}</textarea></label></div><div class="deck-tools"><button type="button" id="open-deck-picker" class="primary" data-action="open-deck-picker">从收藏选卡</button><select id="deck-card-select" aria-label="选择卡牌"><option value="">从已查询的卡牌中添加…</option>${state.cards.map(c=>`<option value="${esc(c.id)}">${esc(c.name)} · ${esc(c.id)}（持有 ${owned(c.id)}）</option>`).join('')}</select><button data-action="add-selected">＋ 加入</button></div><form id="deck-lookup-form" class="row"><input name="code" aria-label="查询并加入卡组的编码" placeholder="也可输入尚未拥有的卡牌编码" maxlength="100" required><button type="submit">查询并加入</button></form><div class="deck-total"><strong>${total(draft.entries)}</strong><span>张 · 计入同名同效果的其他版本</span><span class="badge ${missing?'missing':''}">${rows.some(r=>r.unverified)?'有同名卡资料待核实':(missing?'还缺 '+missing+' 张':'已录入条目均齐全')}</span></div>${draft.entries.length?deckRows(draft.entries):empty('卡组还是空的','从收藏中选择卡牌，或输入编码查询后添加。')}
    <p class="hint">优先使用指定编号，再分配同名、同类别、同效果的其他版本；每张库存只计一次。效果资料不全时仅按编号匹配，此处不校验赛事合法性。</p><div class="editor-actions"><div class="row"><button class="primary" data-action="save-deck">保存卡组</button><button data-action="play-deck">保存并去对战</button><button data-action="export-missing" ${!draft.entries.length?'disabled':''}>导出缺牌</button><button data-action="purchase-plan" ${!draft.entries.length?'disabled':''}>购买推荐</button>
    <button type="button" data-action="complete-comparison" data-include-unowned="true" title="补全本机同名版本资料并重新计算" ${!draft.entries.length?'disabled':''}>补全资料并重算</button>${renderAISubstituteButton(savedDeck)}</div><div class="row">${draft.id?'<button data-action="duplicate-deck">复制</button><button class="danger" data-action="delete-deck">删除</button>':''}</div></div></section>`+(purchaseOpen?renderPurchasePlan():'');
}
function renderDecks(){
  const decks=state.decks.map(d=>{
    const size=total(d.entries);
    const missing=compare(d.entries,deckCollection(d.notes?.includes(basicEnergyMarker)),state.cards).reduce((sum,row)=>sum+row.missing,0);
    return `<div class="deck-list-entry">
      <button class="deck-select ${draft?.id===d.id?'selected':''}" data-action="open-deck" data-id="${esc(d.id)}"><strong>${esc(d.name)}</strong><small>${size} 张 · ${missing?'缺 '+missing+' 张':'卡牌齐全'}</small></button>
      ${renderAISubstituteButton(d,true)}
    </div>`;
  }).join('');
  return title('DECK BUILDER','把珍藏，组进下一场对战。','保存你的构筑，随时知道还差哪几张。','<button class="primary" data-action="new-deck">＋ 新建卡组</button>')+
    `<div class="deck-layout"><div class="deck-list">${decks||'<p class="hint">还没有已保存的卡组。</p>'}${decks?'<p class="hint deck-list-note">需要换牌时会联网使用 Codex 额度。</p>':''}</div><div>${editor()}</div></div>`;
}
function renderCategory(){
  if(!categoryPreview)return '';
  const c=categoryPreview;
  return `<section class="panel"><div class="panel-head"><div><h2>${esc(c.name)} · 选择赛事牌表</h2><p>这是分类统计页，不是一份固定牌表。范围：${c.source.all?'全部变种':'当前变种'}。</p></div><span class="badge">第 ${c.page} / ${c.pageNum} 页</span></div><div class="table-wrap"><table><thead><tr><th>日期 / 赛事</th><th>玩家</th><th>名次</th><th>牌表</th></tr></thead><tbody>${c.choices.map(r=>`<tr><td>${esc(r.date)}<br>${esc(r.tournamentName)}</td><td>${esc(r.playerName)}</td><td>${r.rank??'—'}</td><td><button data-action="select-source-deck" data-url="${esc(r.url)}">读取牌表 #${r.deckId}</button></td></tr>`).join('')}</tbody></table></div>${!c.choices.length?'<p class="notice">此范围没有公开赛事牌表，请更换链接或页码。</p>':''}<div class="import-actions"><button data-action="source-page" data-page="${c.page-1}" ${c.page<=1?'disabled':''}>上一页</button><span class="hint">请选择一条具体牌表，再核对卡牌内容。</span><button data-action="source-page" data-page="${c.page+1}" ${c.page>=c.pageNum?'disabled':''}>下一页</button></div></section>`;
}
function renderStatistics(){
  const s=statisticsPreview;if(!s)return '';
  const selected=s.items.filter(i=>i.quantity>0),count=selected.reduce((n,i)=>n+i.quantity,0);
  const items=s.items.filter(i=>(i.card.name+' '+i.card.id).toLowerCase().includes(statisticsSearch.toLowerCase()));
  return `<section class="panel"><div class="panel-head"><div><h2>${esc(s.name)} · 卡牌投入统计</h2><p>${s.sampleCount} 套样本 · ${s.items.length} 种牌 · ${esc(s.regulation)}</p></div><span class="badge">已选 ${selected.length} 种 / ${count} 张</span></div><p class="notice">这是多套构筑的统计，不是固定牌表。平均投入量只供参考；请填写要导入的整数张数，0 表示不加入。不会自动四舍五入，也不会修改收藏数量。</p><div class="toolbar"><input id="statistics-search" aria-label="筛选统计卡牌" placeholder="搜索名称或编码…" value="${esc(statisticsSearch)}"><select id="statistics-regulation" aria-label="统计赛制">${s.formats.length?s.formats.map(f=>`<option value="${esc(f.regulation)}" ${f.regulation===s.regulation?'selected':''}>${esc(f.regulation)} · ${f.count} 套</option>`).join(''):`<option value="${esc(s.regulation)}">${esc(s.regulation)}</option>`}</select><button class="primary" data-action="preview-statistics" ${selected.length?'':'disabled'}>预览所选卡牌 →</button></div><div class="table-wrap statistics-table"><table><thead><tr><th>卡牌</th><th>平均投入</th><th>携带数量 / 样本套数</th><th>导入张数</th></tr></thead><tbody>${items.map(i=>`<tr><td><div class="card-cell"><button class="text-button" data-action="detail" data-id="${esc(i.card.id)}"><img class="thumb" src="${esc(i.card.image)}" alt="${esc(i.card.name)}" loading="lazy"></button><div><strong>${esc(i.card.name)}</strong><span class="code">${esc(i.card.id)}</span></div></div></td><td>${i.average.toFixed(2)}</td><td>${esc(i.distribution.filter(u=>u.decks>0).map(u=>u.quantity+' 张 / '+u.decks+' 套').join('；'))}</td><td><input type="number" min="0" max="9999" value="${i.quantity}" data-statistic="${esc(i.card.id)}" aria-label="${esc(i.card.name)}导入张数"></td></tr>`).join('')}</tbody></table></div><div class="import-actions"><span class="hint">所有卡牌都可查看，按平均投入量降序显示；可先搜索常用牌再填写数量。</span><button class="primary" data-action="preview-statistics" ${selected.length?'':'disabled'}>预览所选卡牌（${count} 张）</button></div></section>`;
}
function renderImport(){
  const ready=preview?.rows.every(r=>r.status==='resolved');
  const resolved=preview?.rows.filter(r=>r.status==='resolved')||[];
  const missing=resolved.length?compare(resolved.map(r=>({id:r.card.id,quantity:r.quantity})),state.collection,state.cards).reduce((s,e)=>s+e.missing,0):0;
  return `<div class="import-layout">`+title('IMPORT & COMPARE','看看心仪的构筑，还差什么。','导入外部牌表，与本机收藏逐张核对。')+
    `<section class="panel"><div class="panel-head"><div><h2>从具体牌表导入</h2><p>粘贴牌表详情链接，按原表读取卡牌版本与数量，再与收藏对比。</p></div><span class="badge">网址导入</span></div><form id="deck-url-form" class="url-import-form"><label>卡组网址<input id="import-url" type="url" required maxlength="2000" placeholder="https://tcg.mik.moe/decks/list/703018" value="${esc(importUrl)}"></label><button type="submit" class="primary">读取卡组并对比 →</button></form><p class="hint">链接格式：https://tcg.mik.moe/decks/list/牌表编号。读取后显示完整卡表及缺牌结果，核对后确认保存。</p></section>`+
    renderCategory()+
    renderStatistics()+
    `<section class="panel"><div class="panel-head"><div><h2>粘贴简中卡组文本</h2><p>支持通用 TXT / CSV，以及含中文卡名的 tcg.mik.moe 文本导出。</p></div><span class="badge">01 / 解析</span></div><label>卡组名称<input id="import-name" value="${esc(importName)}" maxlength="80"></label><p class="hint">每行格式：数量 [卡名] 系列编码 卡号。示例：4 飞天螳螂 CSM1aC 001</p><textarea id="import-text" rows="9" aria-label="卡组文本" spellcheck="false" placeholder="# 我的牌组&#10;4 飞天螳螂 CSM1aC 001&#10;2 CSM1aC 002">${esc(importText)}</textarea><div class="import-actions"><div class="row"><label class="file-label">↥ 选择 TXT / CSV<input id="import-file" type="file" accept=".txt,.csv,text/plain,text/csv"></label><button class="text-button" data-action="fill-example">填入示例</button></div><button class="primary" data-action="preview-import">解析并对比 →</button></div><p class="hint">CSV 支持 quantity,set_code,number,name，以及 卡牌名称,setCode,cardIndex,平均投入量。统计型文件只接受可明确还原的整数数量。最多 100 行、100 KB。首次查询新卡需联网，逐张解析可能需要片刻。</p></section>`+
    (preview?`<section class="panel"><div class="panel-head"><div><h2>解析预览</h2>${preview.source?`<p>来源：<a href="${esc(preview.source.url)}" target="_blank" rel="noreferrer">tcg.mik.moe 卡组 #${preview.source.deckId||preview.source.categoryId} ↗</a></p>`:''}<p>已匹配 ${resolved.length} / ${preview.rows.length} 行</p></div><span class="badge">02 / 确认</span></div><div class="notice ${ready?'success':''}">${ready?`全部解析成功，合并重复条目后共 ${total(aggregate(resolved.map(r=>({id:r.card.id,quantity:r.quantity}))))} 张，还缺 ${missing} 张。确认后保存为独立卡组。`:`对比不完整：已匹配部分缺 ${missing} 张，另有 ${preview.rows.length-resolved.length} 行未解决。请修改原文后重新解析，不能忽略错误行保存。`}</div><div class="table-wrap"><table><thead><tr><th>行</th><th>原始内容</th><th>结果</th><th>数量</th><th>状态</th></tr></thead><tbody>${preview.rows.map(r=>`<tr><td>${r.line}</td><td class="line-raw">${esc(r.raw)}</td><td>${esc(r.card?.name||'—')}</td><td>${r.quantity||'—'}</td><td class="${r.status==='resolved'?'good':'error-text'}">${esc(r.status==='resolved'?(r.warning||'已匹配'):r.error)}</td></tr>`).join('')}</tbody></table></div><div class="editor-actions"><span class="hint">已计入同名同类别同效果的版本。资料不全时仅按编号匹配。<button class="text-button" data-action="complete-comparison">补全同名卡牌资料并重新对比</button></span><button class="primary" data-action="confirm-import" ${ready?'':'disabled'}>确认保存卡组</button></div></section>`:'')+'</div>';
}
function render(){
  document.body.dataset.auth=currentUser?'signed-in':'signed-out';
  $('#account-name').textContent=currentUser?.username||'';
  if(!currentUser){app.innerHTML=renderLogin();return;}
  if(composingInput)return;
  const active=document.activeElement,focusId=active?.id,position=active?.selectionStart;
  app.innerHTML=tab==='value'?renderValueAlbum():tab==='ai'?renderAI():tab==='collection'?renderCollection():tab==='decks'?renderDecks():renderImport();
  document.querySelectorAll('[data-tab]').forEach(n=>n.classList.toggle('active',n.dataset.tab===tab));
  $('#page-label').textContent={value:'价值卡册',ai:'AI组卡',collection:'我的收藏',decks:'我的牌组',import:'导入与对比'}[tab];
  if(renderedTab!==tab){window.scrollTo(0,0);renderedTab=tab;}
  if(focusId&&document.getElementById(focusId)){const node=document.getElementById(focusId);node.focus();if(position!=null&&node.type!=='number')node.setSelectionRange?.(position,position);}
}
function changeTab(next){tab=next;render();if(next==='ai'){clearTimeout(aiTimer);pollAI();}}
function newDeck(){
  if(dirty)return confirmModal('舍弃未保存的卡组修改？','新建卡组将替换当前编辑内容。','舍弃并新建',()=>{dirty=false;newDeck();});
  draft={id:null,name:'',notes:'',entries:[]};dirty=false;changeTab('decks');$('#deck-name')?.focus();
}
function addEntry(id){const entry=draft.entries.find(e=>e.id===id);if(entry){if(entry.quantity>=9999)throw new Error('数量不能超过 9999');entry.quantity++;}else draft.entries.push({id,quantity:1});dirty=true;render();}
function availableDeckStock(entries){
  const available=new Map(Object.entries(state.collection));
  const rows=compare(entries,state.collection,state.cards);
  for(const row of rows)available.set(row.id,Math.max(0,owned(row.id)-row.quantity));
  for(const row of rows){
    for(const {id,quantity} of row.substitutes||[])available.set(id,available.get(id)-quantity);
  }
  return available;
}
function renderDeckPickerCards(){
  const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/[\s-]/gu,'');
  const search=normalize($('#deck-picker-search').value);
  const selectedOnly=$('#deck-picker-selected').checked;
  const visible=state.cards.filter(c=>owned(c.id)>0&&(!selectedOnly||deckPicker.quantities.has(c.id))&&
    (!search||normalize(c.name).includes(search)||normalize(c.id).includes(search)));
  visible.sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true}));
  const list=$('#deck-picker-list');
  list.innerHTML=visible.length?visible.map(c=>{
    const available=deckPicker.available.get(c.id)||0;
    return `<div class="deck-picker-card"><div class="deck-picker-image">${c.image?`<img class="thumb" src="${esc(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''}</div>
      <div class="deck-picker-card-info"><strong>${esc(c.name)}</strong><div class="code">${esc(c.id)}</div><small>持有 ${owned(c.id)} 张 · 可加 ${available} 张</small></div>
      <label class="deck-picker-amount">加入张数<input type="number" min="0" max="${available}" step="1" value="${deckPicker.quantities.get(c.id)||0}" data-deck-pick="${esc(c.id)}" aria-label="${esc(c.name+' '+c.id)}加入张数" ${available?'':'disabled'}></label></div>`;
  }).join(''):`<p class="muted deck-picker-empty">${search?'没有匹配的收藏卡牌。':selectedOnly?'还没有选卡。':'请先在「我的收藏」录入卡牌。'}</p>`;
  list.scrollTop=0;
}
function updateDeckPickerSummary(){
  const selected=[...deckPicker.quantities.values()].reduce((sum,count)=>sum+count,0);
  $('#deck-picker-summary').textContent=`已选 ${deckPicker.quantities.size} 种 · ${selected} 张 · 加入后共 ${total(draft.entries)+selected} 张`;
  $('#deck-picker-confirm').disabled=!selected;
}
function openDeckPicker(){
  if(!draft)return;
  deckPicker={draft,available:availableDeckStock(draft.entries),quantities:new Map()};
  openModal(`<div class="deck-picker"><div class="modal-head"><h2>从收藏选卡</h2><button type="button" data-action="close-modal" aria-label="关闭">×</button></div>
    <div class="deck-picker-filters"><label>搜索收藏<input id="deck-picker-search" type="search" placeholder="输入名称或卡牌编号…" autocomplete="off"></label>
    <label class="deck-picker-check"><input id="deck-picker-selected" type="checkbox">只看已选</label></div>
    <div id="deck-picker-list" class="deck-picker-list" aria-label="收藏卡牌"></div>
    <p id="deck-picker-error" class="error-text" role="alert" hidden></p>
    <div class="editor-actions deck-picker-footer"><span id="deck-picker-summary" class="muted" aria-live="polite"></span><div class="row">
    <button type="button" data-action="close-modal">取消</button><button type="button" id="deck-picker-confirm" class="primary" data-action="confirm-deck-picker" disabled>加入卡组</button></div></div></div>`);
  renderDeckPickerCards();
  updateDeckPickerSummary();
  $('#deck-picker-search').focus();
}
function changeDeckPickerQuantity(input){
  const id=input.dataset.deckPick;
  const available=deckPicker.available.get(id)||0;
  const value=Number(input.value);
  const valid=!input.validity.badInput&&Number.isInteger(value);
  const count=valid?Math.min(available,Math.max(0,value)):(deckPicker.quantities.get(id)||0);
  if(!valid||count!==value)input.value=count?String(count):'';
  if(count)deckPicker.quantities.set(id,count);
  else deckPicker.quantities.delete(id);
  $('#deck-picker-error').hidden=true;
  updateDeckPickerSummary();
}
function confirmDeckPicker(){
  if(!deckPicker?.quantities.size||draft!==deckPicker.draft)return;
  const available=availableDeckStock(draft.entries);
  if([...deckPicker.quantities].some(([id,count])=>count>(available.get(id)||0))){
    deckPicker.available=available;
    for(const [id,count] of deckPicker.quantities){
      const adjusted=Math.min(count,available.get(id)||0);
      if(adjusted)deckPicker.quantities.set(id,adjusted);
      else deckPicker.quantities.delete(id);
    }
    renderDeckPickerCards();
    updateDeckPickerSummary();
    const error=$('#deck-picker-error');
    error.textContent='可用收藏已变化，已调整选择，请重新核对张数。';
    error.hidden=false;
    return;
  }
  const merged=new Map(draft.entries.map(entry=>[entry.id,entry.quantity]));
  let added=0;
  for(const [id,count] of deckPicker.quantities){
    merged.set(id,(merged.get(id)||0)+count);
    added+=count;
  }
  try{draft.entries=aggregate([...merged].map(([id,quantity])=>({id,quantity})));}
  catch(e){const error=$('#deck-picker-error');error.textContent=e.message;error.hidden=false;return;}
  dirty=true;
  deckPicker=null;
  closeModal();
  render();
  $('#open-deck-picker')?.focus();
  toast(`已加入 ${added} 张，记得保存卡组`);
}
function openModal(html){$('#modal-body').innerHTML=html;if(!$('#modal').open)$('#modal').showModal();}
function openChangePassword(){
  if(!currentUser)return;
  openModal(`<div class="modal-head"><h2>修改密码</h2><button type="button" data-action="close-modal" aria-label="关闭">×</button></div>
    <form id="change-password-form" class="password-form">
    <input type="hidden" name="username" value="${esc(currentUser.username)}" autocomplete="username">
    <label>当前密码<input type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label>
    <label>新密码<input type="password" name="newPassword" autocomplete="new-password" minlength="6" maxlength="128" required placeholder="6–128个字符"></label>
    <label>确认新密码<input type="password" name="confirmPassword" autocomplete="new-password" minlength="6" maxlength="128" required></label>
    <p class="hint">修改后所有设备需要重新登录。${dirty?'当前有未保存的卡组修改，重新登录时会清除。':''}</p>
    <p id="change-password-error" class="error-text" role="alert" hidden></p>
    <div class="editor-actions"><button type="button" data-action="close-modal">取消</button><button type="submit" class="primary">确认修改</button></div></form>`);
  $('#change-password-form input[name="currentPassword"]').focus();
}
function closeModal(){$('#modal').close();}
function confirmModal(heading,message,label,confirm){
  openModal(`<div class="modal-head"><h2>${esc(heading)}</h2><button data-action="close-modal" aria-label="关闭">×</button></div><p>${esc(message)}</p><div class="editor-actions"><button data-action="close-modal">取消</button><button id="confirm-modal" class="primary">${esc(label)}</button></div>`);
  $('#confirm-modal').onclick=()=>{closeModal();confirm();};
}
function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),500);}
function exportMissing(){
  const rows=compare(draft.entries,deckCollection(draft.notes?.includes(basicEnergyMarker)),state.cards).filter(e=>e.missing);
  const now=new Date().toISOString();
  const data=[['卡牌编码','卡牌名称','需求','持有','缺少','匹配模式','计算时间'],...rows.map(e=>[e.id,card(e.id)?.name,e.quantity,e.owned,e.missing,'优先编号，含同名同类别同效果版本',now])];
  download('缺牌清单.csv','\uFEFF'+data.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');toast(rows.length?'缺牌清单已导出':'卡牌齐全，已导出仅含表头的清单');
}
async function readImportUrl(url){
  preview=null;categoryPreview=null;statisticsPreview=null;importUrl=url;toast('正在读取来源页面，请稍候…');
  const result=await api('/binder/api/import-url-preview',{url});
  if(result.kind==='category'){categoryPreview=result;toast('已找到 '+result.name+' 分类，请选择具体赛事牌表');return;}
  if(result.kind==='statistics'){state=await api('/binder/api/state');statisticsPreview=result;statisticsSearch='';toast('已读取卡牌投入统计，请填写要导入的整数张数');return;}
  state=await api('/binder/api/state');importText=result.text;importName=result.name;preview=result;
  toast('牌表已读取，请核对内容后确认保存');
}
async function saveDeck(asCopy=false){
  if(!draft.name.trim())throw new Error('请填写卡组名称');if(!draft.entries.length)throw new Error('请先加入卡牌');
  const id=asCopy?null:draft.id;
  const result=await api(id?'/binder/api/decks/'+id:'/binder/api/decks',{...draft,name:draft.name+(asCopy?'（副本）':''),revision:state.revision},id?'PUT':'POST');
  state=result;draft=structuredClone(state.decks.find(d=>d.id===(result.savedDeckId||id)));dirty=false;toast(asCopy?'已复制并保存卡组':'卡组已保存在本机');
}
function dataModal(){openModal(`<div class="modal-head"><h2>备份与恢复</h2><button data-action="close-modal" aria-label="关闭">×</button></div><div class="backup-buttons"><div><h3>带走你的卡册</h3><p>导出收藏数量、卡组及已查询卡牌资料。图片本身不包含在备份中。</p><button data-action="backup">下载完整 JSON 备份</button></div><div><h3>从备份恢复</h3><p>恢复会替换当前数据。操作前会自动在本机 data 文件夹保留一份旧数据。</p><label class="file-label">选择 JSON 备份<input id="restore-file" type="file" accept=".json,application/json"></label><div id="restore-preview"></div></div></div><p class="hint">数据保存在当前账号的本地卡册中。移动工具文件夹前请先停止服务。</p>`);}
document.addEventListener('click',event=>{
  const nav=event.target.closest('[data-tab]');if(nav){changeTab(nav.dataset.tab);return;}
  const b=event.target.closest('[data-action]');if(!b||b.disabled)return;const id=b.dataset.id;
  const actions={
    'change-password':openChangePassword,
    'auth-mode':()=>{authMode=authMode==='login'?'register':'login';authError='';render();},
    'logout':()=>action(async()=>{
      await api('/binder/api/logout',{});clearAccount();
      try{localStorage.setItem('ptcg.authChanged',String(Date.now()));}catch{}
    }),
    'ai-generate':()=>action(()=>startAI({preference:aiPreference,maxChanges:Number(aiMaxChanges)})),
    'ai-substitute':()=>action(async()=>{
      await startAI({mode:'substitute',deckId:id});
      tab='ai';
    }),
    'ai-cancel':()=>action(async()=>{await api('/binder/api/ai-deck-cancel',{});}),
    'ai-save-substitute':()=>action(async()=>{
      if(aiResult?.mode!=='substitute')return;
      const fields=substitutionDeckFields(aiResult);
      if(hasSavedSubstitution(fields))return;
      state=await api('/binder/api/decks',{...fields,revision:state.revision});
      toast('已保存为新卡组：'+fields.name);
    }),
    'ai-download':()=>{
      if(!aiResult)return;
      const deckText=d=>d.name+'\n'+d.entries.map(e=>e.quantity+' '+(card(e.id)?.name||'')+' '+e.id).join('\n')+'\n\n'+d.guide;
      if(aiResult.mode==='substitute'){
        const label=id=>(card(id)?.name||id)+'（'+id+'）';
        const changes=[...aiResult.equivalents.map(row=>({...row,reason:'同名同效果版本'})),...aiResult.replacements];
        const summary=changes.map(row=>`${label(row.fromId)} → ${label(row.toId)} × ${row.quantity}：${row.reason}`).join('\n');
        download('AI卡组替代方案.txt',`原卡组：${aiResult.source.name}\n基本能量默认自备\n\n${summary}\n\n${deckText(aiResult.deck)}`,'text/plain');
      }else download('AI组卡与推荐玩法.txt',aiResult.explanation+'\n\n'+['baseline','upgrade'].map(k=>deckText(aiResult[k])).join('\n\n'),'text/plain');
    },
    'ai-use':()=>{
      const result=aiResult;
      const d=result?.[b.dataset.kind];
      if(!d)return;
      const use=()=>{
        draft={name:d.name,notes:((result.assumeBasicEnergy?basicEnergyMarker+'\n':'')+'AI组卡建议：'+d.guide).slice(0,2000),entries:structuredClone(d.entries)};
        dirty=true;purchaseOpen=false;changeTab('decks');
      };
      if(dirty)confirmModal('替换未保存构筑？','当前编辑器中有未保存内容。','载入AI卡组',use);else use();
    },
    'refresh-marks':()=>action(async()=>{markJob=await api('/binder/api/regulation-refresh',{});markPollCount=0;clearTimeout(markTimer);markTimer=setTimeout(pollRegulations,100);toast('已开始补全本地全部卡牌的卡标，可继续使用卡册');}),
    'cancel-marks':()=>action(async()=>{await api('/binder/api/regulation-refresh-cancel',{});clearTimeout(markTimer);markTimer=setTimeout(pollRegulations,100);}),
    'refresh-card':()=>action(async()=>{const c=card(id);await api('/binder/api/lookup',{code:c.setCode+' '+c.number,refresh:true});state=await api('/binder/api/state');closeModal();toast('卡牌资料与卡标已刷新，请重新打开查看');}),
    'focus-code':()=>$('#code-input').focus(),
    'sample':()=>{codeInput=b.dataset.code;$('#code-input').value=b.dataset.code;$('#code-input').focus();},
    'confirm-add':()=>action(async()=>{const count=quantity(Number(addQuantity));state=await api('/binder/api/collection',{id:lookup.card.id,quantity:owned(lookup.card.id)+count,valuable:addValuable,finish:addFinishType,revision:state.revision},'PUT');lookup=null;addValuable=false;addFinishType='other';toast('已加入收藏');}),
    'confirm-batch':()=>action(async()=>{
      if(!batchPreview?.rows.length||!batchPreview.rows.every(r=>r.status==='resolved'))throw new Error('请先完成查询并处理错误行');
      const entries=batchPreview.rows.map(r=>({id:r.card.id,quantity:quantity(Number(r.quantity)),valuable:!!r.valuable,finish:r.finish||'other'}));
      state=await api('/binder/api/collection-batch',{entries,revision:state.revision});batchPreview=null;batchText='';toast('本批卡牌已加入收藏');
    }),
    'start-price-batch':()=>action(async()=>{priceBatchJob=await api('/binder/api/value-prices-batch',{mode:b.dataset.mode});priceBatchExpanded=false;priceBatchChoices={};clearTimeout(priceBatchTimer);priceBatchTimer=setTimeout(pollPriceBatch,100);toast(b.dataset.mode==='auto'?'正在批量查询，唯一匹配的参考价会自动更新；手填价保留':'正在批量查价，完成后可统一核对保存');}),
    'cancel-price-batch':()=>action(async()=>{await api('/binder/api/value-prices-batch-cancel',{});clearTimeout(priceBatchTimer);priceBatchTimer=setTimeout(pollPriceBatch,100);}),
    'apply-price-batch':()=>action(async()=>{const selections=(priceBatchJob.rows||[]).flatMap(row=>{const key=priceBatchChoices[priceBatchRowKey(row)];if(!key)return [];const candidate=row.candidates.find(c=>c.key===key);return [{id:row.id,finish:row.finish,key,finishConfirmed:!candidate?.suggestedFinish}];});if(!selections.length)throw new Error('请先选择要保存的参考价');const previous=priceBatchJob.counts.updated;state=await api('/binder/api/value-prices-batch-apply',{jobId:priceBatchJob.id,selections,revision:priceBatchRevision});priceBatchJob=await api('/binder/api/value-prices-batch-status',{});initializeBatchChoices();toast('已保存 '+(priceBatchJob.counts.updated-previous)+' 项参考价，手填价继续优先');}),
    'edit-value-price':()=>editValuePrice(id,b.dataset.finish),
    'lookup-market':()=>action(async()=>{const preview=await api('/binder/api/value-price-candidates',{id,refresh:b.dataset.refresh==='true'});showMarketPrices(id,preview);}),
    'save-market-price':()=>action(async()=>{if(pricePreview?.id!==id)throw new Error('请重新查询参考价');const candidate=pricePreview.candidates.find(c=>c.key===b.dataset.key);const finish=$('[data-market-finish="'+b.dataset.key+'"]').value;if(!finish)throw new Error('请先核对并选择对应工艺');state=await api('/binder/api/value-market-price',{id,finish,key:b.dataset.key,finishConfirmed:!candidate.suggestedFinish,revision:pricePreview.revision},'PUT');closeModal();toast('已保存带日期的转引参考价；手填价优先保留');}),
    'delete-value-price':()=>action(async()=>{const revision=Number($('#value-price-form').dataset.revision);state=await api('/binder/api/value-prices',{id,finish:b.dataset.finish,mode:b.dataset.mode,revision},'DELETE');closeModal();toast('价格记录已删除');}),
    'toggle-value':()=>action(async()=>{state=await api('/binder/api/value-cards',{id,valuable:!inValueAlbum(id),revision:state.revision},'PUT');}),
    'edit-finishes':()=>editFinishes(id),
    'plus':()=>action(async()=>{state=await api('/binder/api/collection',{id,quantity:owned(id)+1,revision:state.revision},'PUT');}),
    'minus':()=>{const counts=state.collectionFinishes?.[id];if(counts&&counts.ball+counts.masterBall+(counts.energyHolo||0)>=owned(id)){editFinishes(id);toast('请先减少相应的工艺数量，再减少持有总数');return;}action(async()=>{state=await api('/binder/api/collection',{id,quantity:Math.max(0,owned(id)-1),revision:state.revision},'PUT');});},
    'detail':()=>{const c=card(id)||lookup?.card;if(!c)return;openModal(`<div class="modal-head"><span class="badge">简体中文 · ${esc(c.rarity)}</span><button data-action="close-modal" aria-label="关闭">×</button></div><div class="detail"><img src="${esc(c.image)}" alt="${esc(c.name)}卡面"><div><h2>${esc(c.name)}</h2><div class="code">${esc(c.setCode)} · ${esc(c.number)}</div><p>持有 ${owned(c.id)} 张</p><p>${regulationBadge(c)}</p><p class="hint">${c.regulationCheckedAt?'卡标核实于 '+esc(c.regulationCheckedAt.slice(0,10)):'这张卡的卡标尚待核实'}</p><button data-action="refresh-card" data-id="${esc(c.id)}">刷新这张卡的资料与卡标</button><p>${esc(c.description)}</p><p><a href="https://tcg.mik.moe/cards/${encodeURIComponent(c.setCode)}/${encodeURIComponent(c.number)}" target="_blank" rel="noreferrer">查看资料来源 ↗</a></p></div></div>`);},
    'new-deck':newDeck,
    'open-deck-picker':openDeckPicker,
    'confirm-deck-picker':confirmDeckPicker,
    'open-deck':()=>{const run=()=>action(async()=>{draft=structuredClone(state.decks.find(d=>d.id===id));dirty=false;await ensureComparisonDetails(draft.entries);});if(dirty)confirmModal('舍弃未保存的修改？','切换卡组将替换当前编辑内容。','舍弃并切换',run);else run();},
    'add-selected':()=>{const selected=$('#deck-card-select').value;if(selected)addEntry(selected);else toast('请先选择一张卡牌',true);},
    'remove-entry':()=>{draft.entries=draft.entries.filter(e=>e.id!==id);dirty=true;render();},
    'play-deck':()=>action(async()=>{await saveDeck(); location.assign('/?play='+encodeURIComponent(draft.id));}),
    'save-deck':()=>action(()=>saveDeck()),
    'duplicate-deck':()=>action(()=>saveDeck(true)),
    'delete-deck':()=>confirmModal('删除这套卡组？','只删除构筑，收藏数量不受影响。','确认删除',()=>action(async()=>{state=await api('/binder/api/decks/'+draft.id,{revision:state.revision},'DELETE');draft=null;dirty=false;toast('卡组已删除');})),
    'export-missing':exportMissing,
    'purchase-plan':()=>action(async()=>{purchaseOpen=!purchaseOpen;if(purchaseOpen)await ensureComparisonDetails(draft.entries);}),
    'complete-comparison':()=>action(async()=>{
      const entries=tab==='import'?(preview?.rows.filter(r=>r.status==='resolved').map(r=>({id:r.card.id}))||[]):(draft?.entries||[]);
      const names=new Set(entries.map(e=>card(e.id)?.name).filter(Boolean));
      const includeUnowned=purchaseOpen||b.dataset.includeUnowned==='true';
      const targets=state.cards.filter(c=>names.has(c.name)&&(includeUnowned||owned(c.id)>0||entries.some(e=>e.id===c.id))&&(!isBasicEnergy(c)&&(c.summaryOnly||!c.description)));
      let failures=0;
      for(const c of targets){try{await api('/binder/api/lookup',{code:c.setCode+' '+c.number,refresh:true});}catch{failures++;}}
      state=await api('/binder/api/state');
      toast(failures?`${failures} 张卡牌资料未能补全，已按现有资料重新对比`:'已按完整资料重新对比',failures>0);
    }),
    'go-import':()=>changeTab('import'),
    'select-source-deck':()=>action(()=>readImportUrl(b.dataset.url)),
    'preview-statistics':()=>{
      const s=statisticsPreview,items=s.items.filter(i=>i.quantity>0);if(!items.length){toast('请至少选择一张卡牌',true);return;}
      const rows=items.map((i,n)=>({line:n+1,raw:i.quantity+' '+i.card.setCode+' '+i.card.number,id:i.card.id,quantity:i.quantity,card:i.card,status:'resolved',warning:'已匹配 · 用户指定 '+i.quantity+' 张'}));
      preview={source:{...s.source,sampleCount:s.sampleCount,regulation:s.regulation},rows};importText=rows.map(r=>r.raw).join('\n');importName=(s.name+' · 自选构筑').slice(0,80);statisticsPreview=null;render();toast('已生成自选牌表，请核对数量与缺牌后确认保存');
    },
    'source-page':()=>{const url=new URL(categoryPreview.source.url);url.searchParams.set('page',b.dataset.page);return action(()=>readImportUrl(url.href));},
    'fill-example':()=>{importText='# 示例牌表（不会改变收藏数量）\n4 飞天螳螂 CSM1aC 001\n2 CSM1aC 002';preview=null;render();},
    'preview-import':()=>action(async()=>{if(!importText.trim())throw new Error('请先粘贴牌表或选择文件');preview=null;toast('正在逐行解析简中卡牌，请稍候…');preview=await api('/binder/api/import-preview',{text:importText});state=await api('/binder/api/state');toast('解析完成，请核对预览');}),
    'confirm-import':()=>{if(!preview?.rows.every(r=>r.status==='resolved'))return;if(dirty){confirmModal('替换当前未保存的构筑？','确认导入后会打开新卡组，当前未保存的修改将被舍弃。','继续导入',()=>{dirty=false;actions['confirm-import']();});return;}action(async()=>{const result=await api('/binder/api/decks',{name:importName,notes:preview.source?'导入来源：'+preview.source.url+(preview.source.kind==='statistics'?'；卡牌投入统计 / 用户指定数量；赛制 '+preview.source.regulation+'；样本 '+preview.source.sampleCount+' 套':''):'由简中牌表文本导入',entries:preview.rows.map(r=>({id:r.card.id,quantity:r.quantity})),revision:state.revision});state=result;draft=structuredClone(state.decks.find(d=>d.id===result.savedDeckId));dirty=false;preview=null;tab='decks';toast('卡组已导入并保存');});},
    'close-modal':closeModal,
    'backup':()=>action(async()=>{const backup=await api('/binder/api/backup');download('卡匣-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(backup,null,2),'application/json');toast('完整备份已导出');}),
    'restore':()=>confirmModal('确认恢复备份？','这将替换当前收藏及卡组；当前数据会自动另存为恢复前备份。','确认替换',()=>action(async()=>{state=await api('/binder/api/restore',{backup:restoreData,revision:state.revision});draft=null;dirty=false;lookup=null;preview=null;restoreData=null;toast('已恢复，恢复前备份已保存在当前账号目录');})),
  };
  try{actions[b.dataset.action]?.();}catch(e){toast(e.message,true);}
});
document.addEventListener('submit',event=>{
  if(event.target.id==='change-password-form'){
    event.preventDefault();
    if(!currentUser||busy)return;
    const values=new FormData(event.target);
    const newPassword=values.get('newPassword');
    const errorNode=$('#change-password-error');
    if(newPassword!==values.get('confirmPassword')){
      errorNode.textContent='两次输入的新密码不一致';errorNode.hidden=false;return;
    }
    const username=currentUser.username;
    errorNode.hidden=true;
    action(async()=>{
      try{
        await api('/binder/api/change-password',{currentPassword:values.get('currentPassword'),newPassword});
        clearAccount();authMode='login';authUsername=username;authError='';
        authNotice='密码已修改，请使用新密码登录';
        try{localStorage.setItem('ptcg.authChanged',String(Date.now()));}catch{}
      }catch(error){
        if(currentUser){errorNode.textContent=error.message;errorNode.hidden=false;}
      }
    });
    return;
  }
  if(event.target.id==='account-login-form'){
    event.preventDefault();
    if(authBusy)return;
    const values=new FormData(event.target);
    authUsername=String(values.get('username'));authBusy=true;authError='';
    const submit=event.target.querySelector('button[type=submit]');submit.disabled=true;
    const epoch=accountEpoch;
    (async()=>{
      try{
        const response=await fetch(authMode==='register'?'/binder/api/register':'/binder/api/login',{
          method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:authUsername,password:values.get('password')}),
        });
        const result=await response.json();
        if(epoch!==accountEpoch)return;
        if(!response.ok)throw new Error(result.error||'登录失败');
        await enterAccount(result);
      }catch(e){authError=e.message;}
      finally{authBusy=false;render();}
    })();
    return;
  }
  if(event.target.id==='value-price-form'){
    event.preventDefault();const form=event.target,values=new FormData(form),id=form.dataset.id;
    action(async()=>{state=await api('/binder/api/value-prices',{id,finish:values.get('finish'),amount:values.get('amount'),asOf:values.get('asOf'),source:values.get('source'),sourceUrl:values.get('sourceUrl'),notes:values.get('notes'),revision:Number(form.dataset.revision)},'PUT');closeModal();toast('参考价已保存');});return;
  }

  if(event.target.id==='finish-count-form'){
    event.preventDefault();const form=event.target,values=new FormData(form);
    action(async()=>{const counts={ball:quantity(Number(values.get('ball')),true),masterBall:quantity(Number(values.get('masterBall')),true),energyHolo:quantity(Number(values.get('energyHolo')),true)};state=await api('/binder/api/collection-finishes',{id:form.dataset.id,...counts,revision:Number(form.dataset.revision)},'PUT');$('#modal').close();toast('工艺数量已保存');});return;
  }

  if(event.target.id==='deck-url-form'){
    event.preventDefault();
    action(()=>readImportUrl(importUrl));
  }
  if(event.target.id==='lookup-form'){
    event.preventDefault();const data=new FormData(event.target),input=String(data.get('code'));
    action(async()=>{lookup=null;const c=await api('/binder/api/lookup',{code:input});state=await api('/binder/api/state');lookup={card:c,input};toast('请核对卡面，再确认加入收藏');});
  }
  if(event.target.id==='batch-entry-form'){
    event.preventDefault();
    action(async()=>{
      batchPreview=null;
      const entries=parsePackEntries(batchSet,batchText);
      const text=entries.map(e=>e.quantity+' '+e.id).join('\n');
      batchPreview=await api('/binder/api/import-preview',{text});state=await api('/binder/api/state');toast('请核对卡面和数量，再统一加入收藏');
    });
  }
  if(event.target.id==='deck-lookup-form'){
    event.preventDefault();const input=new FormData(event.target).get('code');
    action(async()=>{const c=await api('/binder/api/lookup',{code:input});state=await api('/binder/api/state');addEntry(c.id);toast('已加入构筑，记得保存卡组');});
  }
});
document.addEventListener('compositionstart',event=>{
  if(event.target.matches('input,textarea'))composingInput=event.target;
});
document.addEventListener('compositionend',event=>{
  if(composingInput!==event.target)return;
  composingInput=null;
  // Commit the selected characters before filtering or replacing any input node.
  event.target.dispatchEvent(new Event('input',{bubbles:true}));
});
document.addEventListener('input',event=>{
  if(event.isComposing||composingInput===event.target)return;
  const n=event.target;
  if(deckPicker&&n.id==='deck-picker-search'){renderDeckPickerCards();return;}
  if(deckPicker&&n.dataset.deckPick){changeDeckPickerQuantity(n);return;}
  if(n.id==='ai-preference')aiPreference=n.value;
  if(n.id==='ai-max-changes')aiMaxChanges=n.value;
  if(n.id==='code-input')codeInput=n.value;
  if(n.id==='add-valuable')addValuable=n.checked;
  if(n.dataset.batchValue&&batchPreview)batchPreview.rows.find(r=>r.card?.id===n.dataset.batchValue).valuable=n.checked;
  if(n.id==='value-search'){valueQuery=n.value;render();}
  if(n.id==='add-quantity')addQuantity=n.value;
  if(n.id==='collection-search'){query=n.value;render();}
  if(n.id==='deck-name'){draft.name=n.value;dirty=true;}
  if(n.id==='deck-notes'){draft.notes=n.value;dirty=true;}
  if(n.id==='import-name')importName=n.value;
  if(n.id==='statistics-search'){statisticsSearch=n.value;render();}
  if(n.id==='import-url'){importUrl=n.value;if(preview?.source||categoryPreview||statisticsPreview){preview=null;categoryPreview=null;statisticsPreview=null;render();}}
  if(n.id==='import-text'){importText=n.value;if(preview){preview=null;render();}}
  if(n.id==='code-input'&&lookup){lookup=null;render();}
  if(n.id==='batch-set'){batchSet=n.value;if(batchPreview){batchPreview=null;render();}}
  if(n.id==='batch-text'){batchText=n.value;if(batchPreview){batchPreview=null;render();}}
  if(n.dataset.batchQuantity&&batchPreview){batchPreview.rows.find(r=>r.card?.id===n.dataset.batchQuantity).quantity=n.value;}
});
document.addEventListener('change',event=>{
  const n=event.target;
  if(deckPicker&&n.id==='deck-picker-selected'){
    if(n.checked)$('#deck-picker-search').value='';
    renderDeckPickerCards();return;
  }
  if(n.dataset.batchPriceChoice){priceBatchChoices[n.dataset.batchPriceChoice]=n.value;const panel=$('#price-batch-panel'),scroll=panel?.querySelector('.price-batch-table')?.scrollTop||0;if(panel){panel.outerHTML=renderPriceBatch();const table=$('#price-batch-panel .price-batch-table');if(table)table.scrollTop=scroll;}return;}
  if(n.id==='price-edit-finish'){editValuePrice(n.dataset.id,n.value);return;}
  if(n.id==='add-finish'){addFinishType=n.value;return;}
  if(n.dataset.batchFinish&&batchPreview){batchPreview.rows.find(r=>r.card?.id===n.dataset.batchFinish).finish=n.value;return;}
  if(n.id==='purchase-mode'){purchaseMode=n.value;render();return;}
  if(n.dataset.purchasePrice){
    const value=Number(n.value);
    if(n.value&&(!Number.isFinite(value)||value<=0||value>1000000)){toast('价格需为大于0且不超过100万元的数字',true);return;}
    if(n.value)purchasePrices[n.dataset.purchasePrice]=value;else delete purchasePrices[n.dataset.purchasePrice];
    try{localStorage.setItem('ptcg.purchasePrices.'+currentUser.id,JSON.stringify(purchasePrices));}catch{}
    render();return;
  }
  if(n.dataset.statistic){const q=Number(n.value);if(!Number.isInteger(q)||q<0||q>9999){toast('导入张数必须为 0–9999 的整数',true);render();return;}statisticsPreview.items.find(i=>i.card.id===n.dataset.statistic).quantity=q;render();}
  if(n.id==='statistics-regulation'){
    const url=new URL(statisticsPreview.source.url);url.searchParams.set('regulation',n.value);
    const run=()=>action(()=>readImportUrl(url.href));
    if(statisticsPreview.items.some(i=>i.quantity>0))confirmModal('切换赛制并清空本次选择？','新赛制可能包含不同卡牌；尚未生成的数量选择会清空。','切换赛制',run);else run();
  }
  if(n.dataset.entry){const q=Number(n.value);if(!Number.isInteger(q)||q<1||q>9999){toast('需求数量必须为 1–9999 的整数',true);render();return;}draft.entries.find(e=>e.id===n.dataset.entry).quantity=q;dirty=true;render();}
  if(n.id==='import-file')action(async()=>{const f=n.files[0];if(!f)return;if(f.size>100000)throw new Error('导入文件不能超过 100 KB');importText=await f.text();importName=f.name.replace(/\.(csv|txt)$/i,'').slice(0,80)||'导入的卡组';preview=null;categoryPreview=null;statisticsPreview=null;toast('文件已读入，请解析并对比');});
  if(n.id==='restore-file')action(async()=>{const f=n.files[0];if(!f)return;if(f.size>3500000)throw new Error('备份超过 3.5 MB');let b;try{b=JSON.parse(await f.text());}catch{throw new Error('不是有效的 JSON 备份');}if(b.schemaVersion!==1||!Array.isArray(b.cards)||!Array.isArray(b.decks)||!b.collection)throw new Error('备份格式或版本不兼容');restoreData=b;$('#restore-preview').innerHTML=`<p>备份：${b.cards.length} 种已查询卡牌 · ${b.decks.length} 套卡组</p><button class="danger" data-action="restore">恢复这份备份</button>`;});
});
document.addEventListener('error',event=>{const img=event.target;if(img.tagName==='IMG'){img.hidden=true;const fallback=img.parentElement.querySelector('.art-fallback');if(fallback)fallback.hidden=false;}},true);
$('#modal').addEventListener('close',()=>{if(!$('#modal').open)deckPicker=null;});
$('#modal').addEventListener('close',()=>{if(!$('#modal').open&&$('#change-password-form'))$('#modal-body').textContent='';});
$('#data-button').onclick=dataModal;
// Mobile users also have a backup action via the keyboard-accessible footer button.
const backup=document.createElement('button');backup.className='text-button';backup.textContent='备份与恢复';backup.onclick=dataModal;$('footer').append(' · ',backup);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function syncAccountSession(){
  if(busy||authBusy)return;
  try{
    const epoch=accountEpoch;
    const session=await(await fetch('/binder/api/session')).json();
    if(epoch!==accountEpoch)return;
    if(!session.user){clearAccount();render();return;}
    if(session.user.id!==currentUser?.id){await enterAccount(session);return;}
    token=session.token;
    const latest=await api('/binder/api/state');
    if(JSON.stringify(latest)!==JSON.stringify(state)){state=latest;render();toast('已刷新账号数据');}
  }catch{}
}
window.addEventListener('focus',syncAccountSession);
window.addEventListener('storage',event=>{if(event.key==='ptcg.authChanged')syncAccountSession();});
try{
  const session=await(await fetch('/binder/api/session')).json();
  if(session.user)await enterAccount(session);
  else render();
}catch(e){authError='无法连接卡册服务，请稍后重试';render();}
