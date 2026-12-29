'use strict';
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const windows=process.platform==='win32';
const clean=s=>path.resolve(windows?s.replace(/^\\\\\?\\/,''):s);
const norm=s=>windows?clean(s).toLowerCase():clean(s);
function contains(root,cwd){
 const relative=path.relative(norm(root),norm(cwd));
 return !relative||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));
}
function readSettings(home){
 const file=path.join(home,'.codex-global-state.sqlite');
 const keys=['local-projects','thread-project-assignments','projectless-thread-ids',
  'app-server-project-id-by-legacy-project-id-by-host','chatgpt-sidebar-state-v2',
  'unified-sidebar-project-order-v1','project-order'];
 if(!fs.existsSync(file)){
  const legacy=path.join(home,'.codex-global-state.json');
  return fs.existsSync(legacy)?JSON.parse(fs.readFileSync(legacy,'utf8')):{};
 }
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const rows=db.prepare('SELECT key,value FROM settings WHERE key IN ('+keys.map(()=>'?').join(',')+')').all(...keys);
  return Object.fromEntries(rows.map(r=>[r.key,JSON.parse(r.value)]));
 }finally{db.close()}
}
function sidebar(db,config){
 const state=readSettings(config.home);
 const locals=Object.values(state['local-projects']||{});
 const hosts=state['app-server-project-id-by-legacy-project-id-by-host']||{};
 const aliases=new Map(Object.entries(Object.entries(hosts).find(([host])=>
  host.startsWith('local:')&&norm(host.slice(6))===norm(config.home))?.[1]||{}));
 const entries=new Map(),accounts=new Set();
 function link(p,backing){
  if(!backing?.projectId)return;
  aliases.set(backing.projectId,p.key);
  if(backing.accountId)accounts.add(backing.accountId);
 }
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
 if(tables.has('projects')&&tables.has('project_roots')){
  const roots=db.prepare('SELECT path FROM project_roots WHERE project_id=? ORDER BY position');
  for(const row of db.prepare('SELECT * FROM projects ORDER BY position').all()){
   const p={key:row.id,name:row.name,roots:roots.all(row.id).map(r=>clean(r.path))};
   entries.set(row.id,p);
   const backing=JSON.parse(row.metadata||'{}')?.['codex.chatGptBacking'];
   link(p,typeof backing==='string'?JSON.parse(backing):backing);
  }
 }
 for(const local of locals){
  const key=aliases.get(local.id)||local.id;
  let p=entries.get(key);
  if(!p){
   if(aliases.has(local.id)&&tables.has('projects'))continue;
   p={key,name:local.name,roots:(local.rootPaths||[]).map(clean)};
   entries.set(key,p);
  }
  link(p,local.chatGptBacking);
 }
 const cloud=Object.entries(state['chatgpt-sidebar-state-v2']||{});
 for(const [account,cache] of cloud){
  if(accounts.size?!accounts.has(account):cloud.length>1)continue;
  for(const p of cache.projects||[]){
   if(!p.id||aliases.has(p.id)||entries.has(p.id))continue;
   entries.set(p.id,{key:p.id,name:p.name,roots:[],cloud:true});
  }
 }
 if(!entries.size&&config.configured){
  entries.set('configured',{key:'configured',name:path.basename(config.root),roots:[clean(config.root)]});
 }
 const order=(state['unified-sidebar-project-order-v1']||state['project-order']||[])
  .map(x=>x.replace(/^(codex|chatgpt):project:/,'')).map(x=>aliases.get(x)||x);
 const rank=k=>order.includes(k)?order.indexOf(k):Infinity;
 const projects=[...entries.values()].sort((a,b)=>Number(!!a.cloud)-Number(!!b.cloud)||rank(a.key)-rank(b.key));
 const projectless=new Set(state['projectless-thread-ids']||[]);
 const assignments=state['thread-project-assignments']||{};
 const roots=projects.flatMap(p=>p.roots.map(root=>({root,key:p.key}))).sort((a,b)=>b.root.length-a.root.length);
 function owner(t){
  if(projectless.has(t.id)||config.exclude.includes(t.id)||/subagent/i.test(t.source)||!/^[a-f0-9-]{36}$/i.test(t.id))return;
  const assigned=assignments[t.id];
  const key=t.project_id||assigned?.projectId;
  if(key)return aliases.get(key)||key;
  if(assigned||!t.cwd)return;
  // Legacy threads can lack a project ID. Never turn their cwd into a project.
  const matches=roots.filter(r=>contains(r.root,t.cwd));
  if(matches.length>1&&norm(matches[0].root)===norm(matches[1].root))return;
  return matches[0]?.key;
 }
 const column=db.prepare('PRAGMA table_info(threads)').all().some(r=>r.name==='project_id')?',project_id':'';
 return {projects,owner,column};
}
module.exports={sidebar,clean,norm,contains};
