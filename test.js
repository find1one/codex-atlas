const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),{zstdCompressSync}=require('node:zlib');
const {projectTree,splitNotes}=require('./app');
const {indexer,serve}=require('./server');
const {queue,inline,align}=require('./sync');
const {validate,prepare}=require('./review');
const {goalPath}=require('./app');
assert.equal(goalPath('开发',['项目 > 开发']),'项目 > 开发');
assert.equal(goalPath('评估',['甲 > 评估','乙 > 评估']),'评估');
const fixture={items:[{name:'test',id:'source',rows:[
 {time:'1',q:'保留原方法',a:'回复正文\n用户判断｜研究 > 测试｜保留原方法\n项目记录｜研究 > 测试｜已完成｜验证成功｜主线\n项目记录｜研究 > 细节｜已讨论｜其他解释｜留档'},
 {time:'2',q:'旧会话续聊',a:'没有固定格式'},
 {time:'3',q:'未回复',a:''}
]}]};
const record=inline(fixture.items[0].rows[0]);
assert.equal(record.entries.length,2);
assert.equal(record.body,'回复正文');
assert.equal(record.quotes['研究 > 测试'],'保留原方法');
assert.equal(inline({a:'项目记录｜研究 > 测试｜已讨论｜转向｜主线｜4'}).entries[0].part,4);
assert.equal(align(record,{},['阶段 > 研究 > 测试']).entries[0].path,'阶段 > 研究 > 测试');
assert.equal(align(record,{},['阶段 > 研究 > 测试','别处 > 研究 > 测试']).entries[0].path,'研究 > 测试');
assert.equal(inline({a:'项目记录｜方向｜无效｜示例｜主线'}),null);
assert.throws(()=>validate({turns:[]},[{}]));
const candidates=record.entries.map(e=>({...e,main:true}));
const selected={entry:1,section:'验证',goalLabel:'方案取舍',goalSummary:'对照与限制'};
const prune=goals=>validate({turns:[{i:0,entries:candidates,goals}]},[{q:'问题',a:'结果'}])[0].entries;
assert.deepEqual(prune([selected]).map(e=>e.main),[false,true]);
assert.equal(prune([selected])[1].goalSummary,'对照与限制');
assert.equal(prune([]).filter(e=>e.main).length,0);
assert.throws(()=>prune([{...selected,entry:4}]));
assert.equal(splitNotes([{q:'# Diff comments:\n## User Comment 1\nAnnotation target: A\nComment:\n修改图表',a:'已修改'}],0)[0].comment,'修改图表');
const testQueue=async()=>{
 const db={entries:{}};let calls=0,received;
 const q=queue(()=>{received=q.attach(fixture)},{db,auto:true,delay:5,execute:async(batch,all,db)=>{
  calls++;assert.equal(batch.length,1);
  for(const r of batch)db.entries[r.key]={source:'codex-cli',entries:[{path:'新方向 > 结果',summary:'实测',state:'已完成',part:0,main:true}]};
 }});
 q.attach(fixture);q.attach(fixture);
 await new Promise(r=>setTimeout(r,50));
 assert.equal(calls,1);assert.equal(received.sync.waiting,0);
 const t=projectTree(received.items);
 assert.equal(t.nodes.get('研究 > 测试').choices.length,1);
 assert.equal(t.nodes.get('新方向 > 结果').refs.length,1);
 assert.equal(t.nodes.get('研究 > 细节').main,false);
 assert.equal(t.all.filter(m=>!m.review).length,1);
 const r=fixture.items[0].rows[2];r.a='新回复';q.attach(fixture);
 await new Promise(r=>setTimeout(r,50));assert.equal(calls,2);
 q.close();
 const copy=queue(()=>{},{db,delay:5});assert.equal(copy.attach(fixture).sync.waiting,0);copy.close();
 assert.equal(prepare(fixture.items).length,3);
 console.log('PASS: inline, no footer, late answer, cache replay, goal selection');
};
const annotated=[{a:'**示例** | 面积 | 变化 |'},{q:'<response-annotations>[{"id":"a","text":"示例 面积 变化"},{"id":"b","text":"未出现"}]</response-annotations>',
 a:'## 第一节\n:codex-annotation{index="1" id="a"}\n第一段\n## 第二节\n:codex-annotation{index="2" id="b"}\n第二段\n## 总结\n尾声'}];
const parts=splitNotes(annotated,1);
assert.deepEqual(parts.map(p=>p.answer),['第一段','第二段']);
assert.equal(parts[0].source.k,0);
assert.equal(parts[1].source,null);
const dir=fs.mkdtempSync(path.join(__dirname,'fixture-')),root=path.join(dir,'project');
const file=path.join(dir,'sessions','One.jsonl'),two=file+'.zst';
fs.mkdirSync(path.dirname(file));
const db=new DatabaseSync(path.join(dir,'state_5.sqlite'));
db.exec('create table threads(id,cwd,name,rollout_path,source)');
const insert=(p,dir=root,source='vscode')=>db.prepare('insert into threads values(?,?,?,?,?)').run(crypto.randomUUID(),dir,'demo',p,source);
const msg=(s,role='user')=>JSON.stringify({type:'response_item',timestamp:new Date().toISOString(),payload:{type:'message',role,content:[{text:s}]}})+'\n';
if(process.platform!=='win32'){
 const {contains,norm}=require('./sidebar');
 assert.equal(norm(file),file);
 assert.equal(contains(root,path.join(dir,'Project')),false);
}
const scan=indexer(dir,root);
let reads=0;
const app=serve(Object.assign(()=>{reads++;return scan()},{base:dir}),0);
app.on('listening',async()=>{
 const controller=new AbortController();
 try{
  const url='http://127.0.0.1:'+app.address().port+'/api';
  fs.writeFileSync(file,msg('光流')+msg('ok','assistant'));
  insert(file);insert(file,root+'2');insert(file,root,'{"subagent":{}}');
  const r=await fetch(url),tag=r.headers.get('etag'),s=await r.json();
  assert.equal(s.items.length,1);assert.equal(s.items[0].rows[0].a,'ok');
  assert.equal((await fetch(url,{headers:{'If-None-Match':tag}})).status,304);
  assert.equal((await fetch(url,{headers:{origin:'https://example.org'}})).status,403);
  const stream=await fetch(url.replace('/api','/events'),{signal:controller.signal});
  const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader();
  async function event(){
   const timer=setTimeout(()=>controller.abort(),5000);
   try{
    let data='';
    while(!data.includes('\n\n'))data+=(await reader.read()).value;
    return JSON.parse(data.slice(6));
   }finally{clearTimeout(timer)}
  }
  assert.equal((await event()).items.length,1);
  const idle=reads;
  await new Promise(resolve=>setTimeout(resolve,4300));
  assert.equal(reads,idle);
  fs.appendFileSync(file,msg('比较灰度差阈值'));
  assert.equal((await event()).items[0].rows.length,2);
  const next=await fetch(url,{headers:{'If-None-Match':tag}});
  assert.equal((await next.json()).items[0].rows.length,2);
  fs.writeFileSync(two,zstdCompressSync(Buffer.from(msg('中期报告'))));insert(file+'2',root,'{"subagent":{}}');
  const second=path.join(dir,'sessions','two.jsonl');
  fs.writeFileSync(second+'.zst',fs.readFileSync(two));insert(second,path.join(root,'nested'),'cli');
  assert.equal((await event()).items.length,2);
  console.log('PASS: idle, append, new thread notifications');
  const latest=await (await fetch(url)).json();
  assert.equal(latest.items.length,2);assert.equal(latest.items[1].rows[0].q,'中期报告');
  await testQueue();
  console.log('PASS: scope, refresh, ETag, origin, compressed thread, routing');
 }finally{
  controller.abort();app.close();db.close();
  for(const f of [file,two,path.join(dir,'sessions','two.jsonl.zst'),path.join(dir,'state_5.sqlite')])fs.unlinkSync(f);
  fs.rmdirSync(path.dirname(file));fs.rmdirSync(dir);
 }
});
