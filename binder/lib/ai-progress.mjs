import {StringDecoder} from 'node:string_decoder';
export function createAIProgress(now=Date.now){
 const state={startedAt:now(),updatedAt:now(),stage:'准备卡牌资料',logs:[]};
 const log=(stage,message)=>{state.stage=stage;state.updatedAt=now();state.logs.push({time:state.updatedAt,message:String(message).slice(0,600)});if(state.logs.length>150)state.logs.splice(0,state.logs.length-150);};
 let pending='',decoder=new StringDecoder('utf8');
 const event=e=>{
  if(e.type==='thread.started')log('连接模型','CLI会话已建立');
  else if(e.type==='turn.started')log('生成牌组与玩法','模型开始处理组卡请求');
  else if(e.type==='turn.completed')log('校验生成结果','模型已结束输出，正在读取并校验牌组');
  else if(e.type==='turn.failed'||e.type==='error')log('CLI报告错误',String(e.error?.message||e.message||'CLI请求失败').replace(/https?:\/\/\S+/g,'[服务地址]'));
  else if(e.type==='item.started'||e.type==='item.completed'){
   const i=e.item||{};
   // Only public messages and activity labels; never expose reasoning or tool payloads.
   if(i.type==='agent_message'&&e.type==='item.completed'){
    if(/^\s*[{[]/.test(i.text||''))log('接收牌组结果','已收到结构化牌组与玩法内容');
    else if(i.text)log('生成牌组与玩法',i.text);
   }else if(i.type==='command_execution')log('CLI活动',e.type==='item.started'?'CLI开始一项执行活动':'CLI执行活动结束');
   else if(i.type==='mcp_tool_call'||i.type==='web_search')log('CLI活动',e.type==='item.started'?'CLI开始一项工具活动':'CLI工具活动结束');
  }
 };
 const parse=line=>{try{event(JSON.parse(line));}catch{/* non-JSON stdout is not public progress */}};
 return {state,log,stdout(chunk){pending+=decoder.write(Buffer.from(chunk));let at;while((at=pending.indexOf('\n'))>=0){parse(pending.slice(0,at));pending=pending.slice(at+1);}if(pending.length>2e6)pending='';},end(){pending+=decoder.end();if(pending.trim())parse(pending);pending='';},stderr(chunk){const text=String(chunk);if(/reconnecting|retrying|timed out|timeout|rate.limit|unauthorized|authentication|login|connection.*(error|failed)/i.test(text))log('连接状态','CLI正在重试或报告连接/认证问题；请留意后续状态。');}};
}
