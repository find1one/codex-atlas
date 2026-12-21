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
  db.exec('create table threads(id,cwd,name,rollout_path,source)');
  function add(relative,name,source='cli'){
   const file=path.join(home,'sessions',name+'.jsonl');
   const message=(role,text)=>JSON.stringify({type:'response_item',timestamp:'2026-01-01',payload:{type:'message',role,content:[{text}]}});
   fs.writeFileSync(file,message('user',name)+'\n'+message('assistant','Answer '+name+'\n项目记录｜阶段 > '+name+'｜已完成｜OK｜主线')+'\n');
   db.prepare('insert into threads values(?,?,?,?,?)').run(crypto.randomUUID(),path.toNamespacedPath(path.join(home,relative)),name,file,source);
  }
  add('alpha','Alpha');add('alpha/sub','Child');add('beta','Beta');add('beta/nested','Nested');add('agent','Hidden','subagent');
  const reg=registry(config,storage);
  const {primary,projects}=reg.discover();
  assert.equal(projects.length,3);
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
  if(browser)await browser(url,primary,beta);
  console.log('PASS: discovery, legacy scope, cache isolation, validation and settings');
 }finally{
  if(server){server.close();server.closeAllConnections()}
  db.close();
  fs.rmSync(home,{recursive:true,force:true,maxRetries:5});
 }
}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1});
module.exports=test;
