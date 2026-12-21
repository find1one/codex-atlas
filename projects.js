'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const clean=s=>path.resolve(s.replace(/^\\\\\?\\/,''));
const norm=s=>clean(s).toLowerCase();
function contains(root,cwd){
 const relative=path.relative(norm(root),norm(cwd));
 return !relative||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));
}
function registry(config,storage=path.join(__dirname,'.atlas')){
 const ids=new Map();
 const idFor=root=>crypto.createHash('sha256').update(JSON.stringify([norm(config.home),norm(root)])).digest('hex');
 const primary=idFor(config.root);
 const directory=id=>path.join(storage,'projects',id);
 function ensure(root){
  const id=idFor(root);
  if(!ids.has(id)){
   const base=id===primary;
   const file=path.join(directory(id),'settings.json');
   const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
   const settings={
    id,root:clean(root),home:config.home,exclude:config.exclude,
    name:saved.name||path.basename(clean(root))||clean(root),
    goal:saved.goal??(base?config.goal:'记录项目目标、关键决策和验证结果。'),
    auto:saved.auto??(base&&config.auto===true),
    reportFolder:base?config.reportFolder:null,
    recursive:base&&!!config.configured
   };
   ids.set(id,{settings,file,folder:base?storage:directory(id),primary:base});
  }
  return ids.get(id);
 }
 ensure(config.root);
 function discover(){
  const counts=new Map();
  const db=new DatabaseSync(path.join(config.home,'state_5.sqlite'),{readOnly:true});
  try{
   for(const t of db.prepare('SELECT id,cwd,source FROM threads').iterate()){
    if(!t.cwd||!path.isAbsolute(t.cwd)||/subagent/i.test(t.source)||config.exclude.includes(t.id)||!/^[a-f0-9-]{36}$/i.test(t.id))continue;
    const root=config.configured&&contains(config.root,t.cwd)?config.root:t.cwd;
    const {id}=ensure(root).settings;
    counts.set(id,(counts.get(id)||0)+1);
   }
  }finally{db.close()}
  const projects=[...ids.values()].map(({settings:{id,name,root,auto,goal}})=>({
   id,name,root,auto,goal,count:counts.get(id)||0
  })).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  return {primary,projects};
 }
 function update(id,{name,goal,auto}){
  const entry=ids.get(id);
  if(!entry||typeof name!=='string'||!name.trim()||name.length>80||
     typeof goal!=='string'||!goal.trim()||goal.length>4000||typeof auto!=='boolean')return false;
  const next={name:name.trim(),goal:goal.trim(),auto};
  fs.mkdirSync(directory(id),{recursive:true});
  const tmp=entry.file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(next,null,2));
  fs.renameSync(tmp,entry.file);
  Object.assign(entry.settings,next);
  return true;
 }
 return {primary,discover,update,get:id=>ids.get(id)};
}
function context({settings,folder,primary}){
 const catalog=primary?require('./outline.json'):{groups:{},roots:[],goalSections:[],goalDefaults:{}};
 const outline=require('./outline').createOutline(catalog);
 const review=require('./review').createReview(settings,folder,catalog,outline);
 return {project:settings,catalog,outline,review};
}
module.exports={registry,context,contains,norm};
