'use strict';

const statuses=['已完成','待完成','待优化','已讨论'];
function inline(m){
 const lines=m.a.trim().split(/\r?\n/),entries=[],quotes=new Map();
 const norm=s=>s.split(/\s*[>›＞]\s*/).join(' > ');
 while(lines.length){
  const line=lines.at(-1).trim();
  if(!line){lines.pop();continue}
  const [type,route,state,summary,choice,...extra]=line.split(/[|｜]/).map(s=>s.trim());
  if(type==='用户判断'&&route&&state&&m.q.includes(state)){
   quotes.set(norm(route),state);lines.pop();continue;
  }
  if(type!=='项目记录')break;
  if(!route||!statuses.includes(state)||!summary||extra.length>1||!['主线','留档'].includes(choice))return null;
  const part=extra.length?Number(extra[0]):0;
  if(!Number.isSafeInteger(part)||part<0)return null;
  const parts=norm(route).split(' > ');
  if(parts.length<2||parts.length>8||parts.some(p=>!p||p.length>100))return null;
  entries.unshift({path:norm(route),state,summary,main:choice==='主线',part,decision:''});
  lines.pop();
 }
 if(!entries.length)return null;
 return {source:'codex-inline',entries,quotes:Object.fromEntries(quotes),body:lines.join('\n')};
}
function align(item,db,paths=[]){
 if(!item)return item;
 const canonical=route=>{
  if(paths.includes(route))return route;
  const suffixes=paths.filter(p=>p.endsWith(' > '+route));
  if(suffixes.length===1)return suffixes[0];
  const parts=route.split(' > '),head=db.aliases?.[parts.slice(0,2).join(' > ')];
  return typeof head==='string'?[head,...parts.slice(1)].join(' > '):route;
 };
 return {...item,entries:item.entries.map(e=>e.originalPath?e:{...e,path:canonical(e.path)}),
  quotes:Object.fromEntries(Object.entries(item.quotes||{}).map(([k,v])=>[canonical(k),v]))};
}
function queue(onChange,{review=require('./review'),project=require('./config'),catalog=require('./outline.json'),
 outline=require('./outline'),db=review.load(),execute=review.run,auto=project.auto,delay=3500,forest}={}){
 let lastRules;
 const treeFailures=new Set();
 let unsorted=0,reason='',blocked=false;
 const waiting=new Map(),failed=new Set();
 let active=true,timer,current=null,closed=false,latest=[];
 function schedule(){
  if(!active||!auto||closed||blocked||current||timer||(!waiting.size&&!unsorted))return;
  timer=setTimeout(async()=>{
   timer=null;
   const sorting=!!unsorted;
   const batch=sorting?forest.batch():review.chunk([...waiting.values()]);
   if(!batch.length)return;
   current={sorting,size:batch.length,startedAt:Date.now()};
   for(const m of batch)waiting.delete(m.key);
   try{
    onChange();
    if(sorting)await forest.run(batch);
    else await execute(batch,latest,db);
   }catch(e){
    console.error('Codex review failed:',e.message);
    blocked=['NO_CODEX','EACCES','EPERM','TIMEOUT'].includes(e.code)||e.message.startsWith('Codex exit ');
    reason=({NO_CODEX:'找不到 Codex CLI，请检查安装',EACCES:'访问被拒绝',EPERM:'操作权限不足',TIMEOUT:'Codex 请求超过 10 分钟'})[e.code]||
     (e.message.startsWith('Codex exit ')?'Codex 调用失败，退出码 '+e.message.split(' ')[2]:
      e.code?'本地错误 '+e.code:'模型返回的结果不完整或格式不符');
    for(const m of batch)if(sorting)treeFailures.add(m.id);else failed.add(m.key);
   }finally{
    current=null;
    if(!closed)onChange();
   }
  },delay);
 }
 function attach(data){
  const rules=project.rulePaths;
  const signature=JSON.stringify(rules);
  if(signature!==lastRules){treeFailures.clear();lastRules=signature}
  latest=review.prepare(data.items);
  const map=new Map(data.items.map(t=>[t.id,t.rows]));
  waiting.clear();
  const known=[];
  for(const m of latest){
   const group=map.get(m.thread),r=group[m.k];
   const native=inline(m);
   const item=outline.project(native?align(native,{},known):db.entries[m.key],m.key);
   if(item)for(const e of item.entries)if(!known.includes(e.path))known.push(e.path);
   m.review=item;
   r.digest=m.key;r.review=item||null;
   if(!item&&!failed.has(m.key)&&(r.a||m.k<group.length-1||r.finished))waiting.set(m.key,m);
  }
  unsorted=forest?.attach(latest,data.items,treeFailures)||0;
  schedule();
  if(rules)for(const m of latest){
   if(!m.review)continue;
   const quotes={};
   for(const e of m.review.entries){
    const quote=m.review.quotes?.[e.path];
    e.path=e.rulePath||'';
    if(quote&&e.path)quotes[e.path]=quote;
    delete e.rank;
   }
   m.review.quotes=quotes;
  }
  const {goalSections,goalDefaults}=catalog;
  data.sync={auto,reason,blocked,running:!!current,current,failed:failed.size,treeFailures:treeFailures.size,unsorted,waiting:waiting.size,goal:project.goal,goalSections,goalDefaults,rulePaths:rules};
  return data;
 }
 function configure(enabled,visible){
  active=visible;auto=enabled;
  if(!active||!auto){clearTimeout(timer);timer=null}
  else schedule();
 }
 return {attach,configure,get running(){return !!current},close(){closed=true;clearTimeout(timer)},retry(){failed.clear();treeFailures.clear();reason='';blocked=false;onChange()}};
}
module.exports={queue,inline,align};
