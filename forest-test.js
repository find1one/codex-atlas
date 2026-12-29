'use strict';
const assert=require('node:assert/strict');
const {classifier}=require('./forest');
const {queue}=require('./sync');
const {forestView,projectTree}=require('./app');
const review=require('./review');
const data={items:[{id:'t',name:'插件',rows:[
 {q:'两个插件',a:'项目记录｜开发 > 发布｜已完成｜甲｜主线\n项目记录｜开发 > 发布｜已完成｜乙｜主线',time:'1'},
 {q:'通用',a:'共享方式',time:'2'}
]}]};
async function test(){
 const db={entries:{}},key=review.prepare(data.items)[1].key;
 db.entries[key]={entries:[{path:'开发 > 发布',summary:'共享',part:0}]};
 let saved,calls=0;
 const mock={...review,folder:__filename,store:(_,v)=>saved=v,call:async(prompt,schema)=>{
  assert.equal(schema,'forest.schema.json');
  if(++calls===1)return {results:[{i:0,tree:'A'}]};
  if(calls===2)return {results:[{i:1,tree:'B'},{i:0,tree:'A'},{i:2,tree:'公共知识'}]};
  assert(prompt.includes('"existing":[["A","甲"]'));
  return {results:[{i:0,tree:'待归类'}]};
 }};
 const forest=classifier(mock,{name:'测试'});
 let sync;
 const q=queue(()=>sync=q.attach(data).sync,{review:mock,forest,db,auto:false,delay:2});
 sync=q.attach(data).sync;
 assert.equal(sync.unsorted,3);assert.equal(calls,0);
 async function until(check){
  for(let i=0;i<100&&!check();i++)await new Promise(r=>setTimeout(r,5));
  assert(check());
 }
 q.configure(true,true);
 await until(()=>sync.treeFailures===3);
 assert.equal(saved,undefined);
 q.retry();await until(()=>!sync.treeFailures&&!sync.unsorted);
 assert.equal(Object.keys(saved).length,3);
 const f=forestView(data.items,{}),map=projectTree(f.view);
 assert.equal(map.nodes.get('A > 开发 > 发布').refs.length,1);
 assert.equal(map.nodes.get('B > 开发 > 发布').refs[0].e.summary,'乙');
 assert.equal(map.all.length,2);
 const scoped=forestView(data.items,{filter:'A'});
 assert.deepEqual(projectTree(scoped.view).all.map(m=>m.refs.map(r=>r.e.summary)),[['共享'],['甲']]);
 const id=f.results[0].e.resultId;
 const moved=forestView(data.items,{treePins:{[id]:'B'}});
 assert.equal(moved.counts.get('B'),2);
 assert.equal(data.items[0].rows[0].review.entries[0].tree,'A');
 data.items[0].rows.push({q:'未知',a:'项目记录｜讨论 > 未知｜已讨论｜问题｜留档',time:'3'});
 sync=q.attach(data).sync;assert.equal(sync.unsorted,1);
 await until(()=>!sync.unsorted);
 assert.equal(calls,3);assert.equal(forestView(data.items,{}).counts.get('待归类'),1);
 q.close();
 let attempts=0;
 const interrupted=queue(()=>sync=interrupted.attach(data).sync,{review:mock,db,auto:true,delay:2,
  forest:classifier({...mock,call:async()=>{
   attempts++;
   if(attempts===1)throw Object.assign(Error('CLI missing'),{code:'NO_CODEX'});
   return {results:['A','B','公共知识','待归类'].map((tree,i)=>({i,tree}))};
  }},{name:'测试'})});
 sync=interrupted.attach(data).sync;
 await until(()=>sync.blocked);
 assert.match(sync.reason,/找不到 Codex CLI/);
 interrupted.retry();
 await until(()=>!sync.unsorted&&!sync.treeFailures);
 assert.equal(sync.reason,'');assert.equal(attempts,2);interrupted.close();
 console.log('PASS: cache and inline history, rejected partial batch, retry, same-path isolation, shared references, incremental updates');
}
test().catch(err=>{console.error(err);process.exitCode=1});
