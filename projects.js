'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {parseTreeRules}=require('./rules');
const {sidebar,norm,contains}=require('./sidebar');
function registry(config,storage=path.join(__dirname,'.atlas')){
 const ids=new Map();
 const hash=value=>crypto.createHash('sha256').update(JSON.stringify([norm(config.home),value])).digest('hex');
 const original=hash(norm(config.root));
 const directory=id=>path.join(storage,'projects',id);
 const fileName=path.join(storage,'projects','bindings.json');
 const bindings=fs.existsSync(fileName)?JSON.parse(fs.readFileSync(fileName,'utf8')):{};
 let primary;
 function discover(){
  const db=new DatabaseSync(path.join(config.home,'state_5.sqlite'),{readOnly:true});
  const counts=new Map();
  let list;
  try{
   const {projects,owner,column}=sidebar(db,config);
   list=projects;
   for(const t of db.prepare('SELECT id,cwd,source'+column+' FROM threads').iterate()){
    const key=owner(t);
    if(key)counts.set(key,(counts.get(key)||0)+1);
   }
  }finally{db.close()}
  const projects=[],known=new Set(Object.values(bindings));
  let changed=false;
  for(const p of list){
   // Bind each old path-based cache once. Later root moves follow the native project ID.
   const native=hash(['project',p.key]);
   const mainRoot=p.roots.find(r=>norm(r)===norm(config.root));
   const root=mainRoot||p.roots[0]||'';
   if(!bindings[native]){
    const previous=root&&hash(norm(root));
    const unique=root&&list.filter(other=>other.roots.some(r=>norm(r)===norm(root))).length===1;
    bindings[native]=unique&&!known.has(previous)?previous:native;
    known.add(bindings[native]);changed=true;
   }
   const id=bindings[native],base=id===original;
   const file=path.join(directory(id),'settings.json');
   const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
   const settings=ids.get(id)?.settings||{};
   Object.assign(settings,{
    id,root,home:config.home,exclude:config.exclude,projectKey:p.key,configured:config.configured,
    name:saved.name||p.name||path.basename(root),
    goal:saved.goal??(base?config.goal:'记录项目目标、关键决策和验证结果。'),
    rulesChosen:!!saved.treeMode,treeMode:saved.treeMode||'model',treeRules:saved.treeRules||'',
    rulePaths:saved.treeMode==='explicit'?parseTreeRules(saved.treeRules):null,
    auto:saved.auto??(base&&config.auto===true),
    reportFolder:base?config.reportFolder:null
   });
   ids.set(id,{settings,file,folder:base?storage:directory(id),primary:base});
   projects.push({id,name:settings.name,root,roots:p.roots,cloud:!!p.cloud,auto:settings.auto,rulesChosen:settings.rulesChosen,treeMode:settings.treeMode,treeRules:settings.treeRules,goal:settings.goal,count:counts.get(p.key)||0});
  }
  if(changed){
   fs.mkdirSync(path.dirname(fileName),{recursive:true});
   const tmp=fileName+'.'+process.pid+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify(bindings));fs.renameSync(tmp,fileName);
  }
  for(const id of ids.keys())if(!projects.some(p=>p.id===id))ids.delete(id);
  primary=ids.has(original)?original:projects[0]?.id;
  return {primary,legacy:ids.has(original)?original:null,projects};
 }
 function update(id,{name,goal,auto,treeMode,treeRules}){
  const entry=ids.get(id);
  if(!entry||typeof name!=='string'||!name.trim()||name.length>80||
     typeof goal!=='string'||!goal.trim()||goal.length>4000||typeof auto!=='boolean')return false;
  if(treeMode===undefined)treeMode=entry.settings.treeMode;
  if(treeRules===undefined)treeRules=entry.settings.treeRules;
  if(!['model','explicit'].includes(treeMode)||typeof treeRules!=='string'||treeRules.length>8000)return false;
  let rulePaths=null;
  if(treeMode==='explicit'){
   try{rulePaths=parseTreeRules(treeRules)}catch{return false}
  }
  const next={name:name.trim(),goal:goal.trim(),auto,treeMode,treeRules};
  fs.mkdirSync(directory(id),{recursive:true});
  const tmp=entry.file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(next,null,2));
  fs.renameSync(tmp,entry.file);
  Object.assign(entry.settings,next,{rulePaths,rulesChosen:true});
  return true;
 }
 return {get primary(){if(!primary)discover();return primary},discover,update,get:id=>ids.get(id)};
}
function context({settings,folder,primary}){
 const catalog=primary?require('./outline.json'):{groups:{},roots:[],goalSections:[],goalDefaults:{}};
 const outline=require('./outline').createOutline(catalog);
 const review=require('./review').createReview(settings,folder,catalog,outline);
 return {project:settings,catalog,outline,review,forest:require('./forest').classifier(review,settings)};
}
module.exports={registry,context,contains,norm};
