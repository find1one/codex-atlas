'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {DatabaseSync}=require('node:sqlite'),{once}=require('node:events'),{spawn}=require('node:child_process');
const assert=require('node:assert/strict');

async function portFree(){
 const probe=net.createServer().listen(18746,'127.0.0.1');
 await once(probe,'listening');
 probe.close();
}
async function run(){
 await portFree();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'Atlas 测试-')),home=path.join(root,'Home');
 try{
  // Launch a separate copy: never read project.json, .atlas, or actual conversations.
  const app='dist/AtlasSmoke.app';
  for(const file of [app,'vendor','index.html','app.js','map.js','map.css','forest.js','rules.js','outline.json','outline.js','review.js','sync.js',
                     'sidebar.js','projects.js','config.js','server.js']){
   fs.cpSync(path.join(__dirname,'..',file),path.join(root,file),{recursive:true});
  }
  fs.mkdirSync(path.join(home,'sessions'),{recursive:true});
  const db=new DatabaseSync(path.join(home,'state_5.sqlite'));
  db.exec('create table threads(id,cwd,name,rollout_path,source,project_id);create table projects(id,name,position);create table project_roots(project_id,position,path)');
  for(const [i,name] of ['First','Second'].entries()){
   const file=path.join(home,'sessions',name+'.jsonl');
   const message=(role,text)=>JSON.stringify({type:'response_item',timestamp:'2026-01-01',payload:{type:'message',role,content:[{text}]}});
   fs.writeFileSync(file,message('user',name)+'\n'+message('assistant',name+' $\\frac{1}{2}$\n项目记录｜Example > View｜已完成｜Example｜主线'));
   db.prepare('insert into projects values(?,?,?)').run(name,name,i);
   db.prepare('insert into project_roots values(?,?,?)').run(name,0,path.join(root,name));
   db.prepare('insert into threads values(?,?,?,?,?,?)').run(crypto.randomUUID(),root,name,file,'cli',name);
  }
  db.close();
  const child=spawn(path.join(root,app,'Contents/MacOS/Atlas'),['--fixture'],{
   cwd:root,env:{...process.env,CODEX_HOME:home},stdio:'inherit',timeout:30000
  });
  const [code,signal]=await once(child,'exit');
  assert.equal(code,0,'Atlas failed: '+(signal||code));
  const settings=fs.globSync('.atlas/projects/*/settings.json',{cwd:root});
  assert.equal(settings.length,1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,settings[0]))).name,'Saved');
  for(let i=0;;i++){
   try{await portFree();break}
   catch(e){if(i>=30)throw e;await new Promise(resolve=>setTimeout(resolve,100))}
  }
  console.log('PASS: macOS layout, desktop server, WebKit math, columns, settings, switching, close and port release');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
run().catch(e=>{console.error(e);process.exitCode=1});
