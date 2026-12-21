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
 outline=require('./outline'),db=review.load(),execute=review.run,auto=project.auto,delay=3500}={}){
 const waiting=new Map(),failed=new Set();
 let active=true,timer,running=false,closed=false,latest=[];
 function schedule(){
  if(!active||!auto||closed||running||timer||!waiting.size)return;
  timer=setTimeout(async()=>{
   timer=null;
   const batch=review.chunk([...waiting.values()]);
   if(!batch.length)return;
   running=true;
   for(const m of batch)waiting.delete(m.key);
   try{
    onChange();
    await execute(batch,latest,db);
   }catch(e){
    console.error('Codex review failed:',e.message);
    for(const m of batch)failed.add(m.key);
   }finally{
    running=false;
    if(!closed)onChange();
   }
  },delay);
 }
 function attach(data){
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
  schedule();
  const {goalSections,goalDefaults}=catalog;
  data.sync={auto,running,failed:failed.size,waiting:waiting.size,goal:project.goal,goalSections,goalDefaults};
  return data;
 }
 function configure(enabled,visible){
  active=visible;auto=enabled;
  if(!active||!auto){clearTimeout(timer);timer=null}
  else schedule();
 }
 return {attach,configure,get running(){return running},close(){closed=true;clearTimeout(timer)},retry(){failed.clear();onChange()}};
}
module.exports={queue,inline,align};
