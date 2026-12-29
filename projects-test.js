'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {once}=require('node:events');
const {DatabaseSync}=require('node:sqlite');
const {serve}=require('./server');
const {registry,context}=require('./projects');

async function test(browser){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-projects-'));
 const root=path.join(home,'alpha'),storage=path.join(home,'storage');
 const config={home,root,configured:true,goal:'Initial',exclude:[],auto:false};
 const db=new DatabaseSync(path.join(home,'state_5.sqlite'));
 let server;
 try{
  fs.mkdirSync(path.join(home,'sessions'));
  db.exec('create table threads(id,cwd,name,rollout_path,source,project_id);create table projects(id,name,position);create table project_roots(project_id,position,path)');
  for(const [i,[id,name,dirs]] of [
    ['a','Alpha map',['alpha','extra']],['b','beta',['beta']],['n','Nested map',['beta/nested']]
  ].entries()){
   db.prepare('insert into projects values(?,?,?)').run(id,name,i);
   dirs.forEach((d,j)=>db.prepare('insert into project_roots values(?,?,?)').run(id,j,path.join(home,d)));
  }
  function add(relative,name,source='cli'){
   const file=path.join(home,'sessions',name+'.jsonl');
   const message=(role,text)=>JSON.stringify({type:'response_item',timestamp:'2026-01-01',payload:{type:'message',role,content:[{text}]}});
   const extra=name==='Beta'?'\n项目记录｜阶段 > Beta｜已完成｜第二项｜主线':'';
   fs.writeFileSync(file,message('user',name)+'\n'+message('assistant','Answer '+name+'\n项目记录｜阶段 > '+name+'｜已完成｜OK｜主线'+extra)+'\n');
   const id=crypto.randomUUID();
   db.prepare('insert into threads values(?,?,?,?,?,?)').run(id,path.toNamespacedPath(path.join(home,relative)),name,file,source,name==='Alpha'?'a':null);
   return id;
  }
  add('wrong','Alpha');add('extra/sub','Child');const moved=add('alpha','Beta');
  add('temporary','Unassigned');
  const ignored=add('alpha','NoProject');
  const globalDb=new DatabaseSync(path.join(home,'.codex-global-state.sqlite'));
  globalDb.exec('create table settings(key,value)');
  const set=(key,value)=>globalDb.prepare('insert into settings values(?,?)').run(key,JSON.stringify(value));
  set('app-server-project-id-by-legacy-project-id-by-host',{['local:'+home]:{legacy:'b'}});
  set('thread-project-assignments',{[moved]:{projectId:'legacy'}});
  set('projectless-thread-ids',[ignored]);
  set('local-projects',{legacy:{id:'legacy',name:'beta',rootPaths:[path.join(home,'beta')],chatGptBacking:{accountId:'acct',projectId:'linked'}}});
  set('chatgpt-sidebar-state-v2',{acct:{projects:[{id:'linked',name:'beta'},{id:'cloud',name:'Remote'}]}});
  globalDb.close();
  add('beta/nested','Nested');add('agent','Hidden','subagent');
  const reg=registry(config,storage);
  const {primary,projects}=reg.discover();
  assert.deepEqual(projects.map(p=>p.name),['Alpha map','beta','Nested map','Remote']);
  assert.equal(projects[0].roots.length,2);
  assert.equal(projects[2].count,1);
  assert.equal(projects[3].cloud,true);
  assert.equal(projects.find(p=>p.id===primary).count,2);
  const beta=projects.find(p=>p.name==='beta').id;
  const a=context(reg.get(primary)),b=context(reg.get(beta));
  assert.equal(a.review.journal,path.join(storage,'reviews.json'));
  assert.notEqual(a.review.journal,b.review.journal);
  a.review.store(a.review.journal,{entries:{original:{}}});
  assert.deepEqual(b.review.load().entries,{});
  assert.deepEqual(b.outline.paths,[]);
  server=serve(null,0,true,config,storage);
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  const read=async suffix=>(await fetch(url+suffix)).json();
  const api=id=>read('/api?project='+id);
  const change=(id,data,origin=url)=>fetch(url+'/settings?project='+id,{method:'POST',
   headers:{origin,'sec-fetch-site':'same-origin'},body:JSON.stringify(data)});
  await read('/projects');
  assert.deepEqual((await api(beta)).items.map(t=>t.name),['Beta']);
  assert.equal((await api(primary)).items.length,2);
  const settings={name:'Test B',goal:'Goal B',auto:true};
  assert.equal((await change(beta,settings,'https://example.com')).status,403);
  assert.equal((await change('invalid',settings)).status,404);
  assert.equal((await change(beta,{...settings,auto:'false'})).status,400);
  assert.equal((await change(beta,settings)).status,204);
  assert.equal((await api(beta)).sync.goal,'Goal B');
  assert.equal((await api(primary)).sync.goal,'Initial');
  assert.equal((await api(primary)).sync.auto,false);
  assert.equal(registry(config,storage).discover().projects.find(p=>p.id===beta).auto,true);
  await change(beta,{...settings,auto:false});
  assert.equal((await change(beta,{...settings,treeMode:'explicit',treeRules:'课程一 > '})).status,400);
  assert.equal((await change(beta,{...settings,treeMode:'custom'})).status,400);
  const empty=projects.find(p=>p.name==='Remote').id;
  const manual={name:'Remote',goal:'两门课',auto:false,treeMode:'explicit',treeRules:'课程一：定义、方法、为什么、改进\n课程二 > 公式'};
  assert.equal((await change(empty,manual)).status,204);
  const saved=registry(config,storage);
  saved.discover();
  assert.deepEqual(saved.get(empty).settings.rulePaths,(await api(empty)).sync.rulePaths);
  assert.equal(saved.get(empty).settings.rulePaths.length,5);
  assert.equal((await api(primary)).sync.rulePaths,null);
  if(browser)await browser(url,primary,beta,empty);
  console.log('PASS: discovery, legacy scope, cache isolation, validation and settings');
 }finally{
  if(server){server.close();server.closeAllConnections()}
  db.close();
  fs.rmSync(home,{recursive:true,force:true,maxRetries:5});
 }
}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1});
module.exports=test;
