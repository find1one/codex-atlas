'use strict';
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {zstdDecompressSync}=require('node:zlib');
const config=require('./config');
const {home,root:project}=config;
const norm=s=>path.resolve(s.replace(/^\\\\\?\\/,'')).toLowerCase();
function parse(text){
  const rows=[];
  for(const line of text.split('\n')){
    if(!line.trim())continue;
    let j;
    try{j=JSON.parse(line)}catch{continue}
    const p=j.payload;
    if(j.type==='event_msg'&&p.type==='task_complete'&&rows.length)rows.at(-1).finished=true;
    if(j.type!=='response_item'||p?.type!=='message')continue;
    const s=p.content.map(x=>x.text||'').join(' ').trim();
    if(p.role==='user'&&s&&!/^(<|# AGENTS|\[Request interrupted)/.test(s)){
      rows.push({time:j.timestamp,q:s,a:''});
    }else if(p.role==='assistant'&&p.phase!=='commentary'&&s&&rows.length){
      const row=rows.at(-1);
      row.a+=(row.a?'\n\n':'')+s;
    }
  }
  return rows;
}
function indexer(base,root){
  const cache=new Map();
  const folder=path.resolve(root,config.reportFolder||'.');
  function scan(){
    const db=new DatabaseSync(path.join(base,'state_5.sqlite'),{readOnly:true});
    let threads;
    try{
      threads=db.prepare('SELECT id,cwd,name,rollout_path,source FROM threads').all();
    }finally{db.close()}
    const items=[],errors=[];
    for(const t of threads){
      const cwd=norm(t.cwd||'.');
      if((cwd!==norm(root)&&!cwd.startsWith(norm(root)+path.sep))||
        /subagent/i.test(t.source)||config.exclude.includes(t.id)||!/^[a-f0-9-]{36}$/i.test(t.id))continue;
      try{
        let file=norm(t.rollout_path);
        if(!['sessions','archived_sessions'].some(d=>file.startsWith(norm(path.join(base,d))+path.sep)))throw Error('path');
        if(!fs.existsSync(file))file+='.zst';
        const stat=fs.statSync(file), sig=[file,stat.size,stat.mtimeMs].join('|');
        let entry=cache.get(t.id);
        if(entry?.sig!==sig){
          const raw=fs.readFileSync(file);
          entry={sig,rows:parse((file.endsWith('.zst')?zstdDecompressSync(raw):raw).toString('utf8'))};
          cache.set(t.id,entry);
        }
        if(entry.rows.length)items.push({id:t.id,name:t.name||entry.rows[0].q.replace(/^# Files[\s\S]*?## My request.*?\n/,'').slice(0,42)||'未命名会话',rows:entry.rows});
      }catch{errors.push(t.id.slice(-8))}
    }
    const reports={};
    const files=new Set();
    for(const t of items)for(const row of t.rows){
      if(!row.a.includes('visualize'))continue;
      const link=[...row.a.matchAll(/\]\(([^)\n]+\/README\.md)\)/gi)]
        .map(x=>norm(x[1])).find(p=>path.dirname(path.dirname(p))===norm(folder));
      if(link){row.report=path.basename(path.dirname(link));files.add(row.report)}
    }
    for(const name of files){
      const file=path.join(folder,name,'README.md');
      if(!fs.existsSync(file))continue;
      try{
        if(norm(fs.realpathSync(file))!==norm(file)||fs.statSync(file).size>500000)continue;
        reports[name]=fs.readFileSync(file,'utf8').replace(/\r/g,'');
      }catch{errors.push(name)}
    }
    return {items,errors,reports};
  }
  scan.base=base;
  scan.folder=folder;
  return scan;
}
function monitor({base,folder},notify,fail){
  const watchers=[];
  let timer,started=0;
  const schedule=()=>{
    if(!started)started=Date.now();
    clearTimeout(timer);
    timer=setTimeout(()=>{started=0;notify()},Math.max(0,Math.min(350,started+1500-Date.now())));
  };
  function watch(folder,recursive,filter){
    const w=fs.watch(folder,{recursive},(_,file)=>{
      if(!file||filter.test(file))schedule();
    });
    w.on('error',fail);
    watchers.push(w);
  }
  function stop(){
    clearTimeout(timer);
    for(const w of watchers)w.close();
  }
  try{
    if(folder&&fs.existsSync(folder))watch(folder,true,/^[^\\/]+[\\/]README\.md$/i);
    watch(base,false,/^(state_5\.sqlite(?:-wal)?|session_index\.jsonl)$/i);
    for(const name of ['sessions','archived_sessions']){
      const dir=path.join(base,name);
      if(fs.existsSync(dir))watch(dir,true,/\.jsonl(?:\.zst)?$/i);
    }
  }catch(err){stop();throw err}
  return stop;
}
function serve(scan,port,live=false){
  const updates=live?require('./sync').queue(()=>publish()):null;
  let current='',version=0;
  const clients=new Set();
  let stop,lastSent='',retry;
  function disconnect(){
    stop?.();stop=null;clearTimeout(retry);
    for(const client of clients)client.end();
    clients.clear();lastSent='';
  }
  function snapshot(){
    const data=scan();
    const next=JSON.stringify(updates?updates.attach(data):data);
    if(current!==next){current=next;version++}
  }
  function publish(newClient){
    clearTimeout(retry);
    try{snapshot()}catch{
      for(const c of clients)c.write('event: unavailable\ndata: retry\n\n');
      lastSent='';retry=setTimeout(()=>publish(),2000);return;
    }
    for(const c of clients){
      if(lastSent!==current||newClient===c)c.write('data: '+current+'\n\n');
    }
    lastSent=current;
  }
  const app=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    const host='127.0.0.1:'+app.address().port;
    if(updates&&req.method==='POST'&&req.url==='/retry'&&req.headers.host===host&&
       req.headers.origin==='http://'+host&&req.headers['sec-fetch-site']==='same-origin'){
      updates.retry();res.writeHead(204);return res.end();
    }
    if(req.method!=='GET'||req.headers.host!==host||
      (req.headers.origin&&req.headers.origin!=='http://'+host)||
      ['cross-site','same-site'].includes(req.headers['sec-fetch-site'])){
      res.writeHead(403);return res.end();
    }
    try{
      if(req.url==='/events'){
        if(!stop)stop=monitor(scan,()=>publish(),disconnect);
        res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'});
        clients.add(res);
        res.on('close',()=>{if(clients.delete(res)&&!clients.size)disconnect()});
        publish(res);
        return;
      }
      if(req.url==='/api'){
        snapshot();
        const tag='"'+process.pid+'-'+version+'"';
        res.setHeader('ETag',tag);
        if(req.headers['if-none-match']===tag){res.writeHead(304);return res.end()}
        res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(current);
      }
      const font=req.url.match(/^\/vendor\/katex\/fonts\/KaTeX_[A-Za-z0-9-]+\.(woff2?|ttf)$/);
      if(!font&&!['/','/app.js','/vendor/markdown-it.min.js','/vendor/katex/katex.min.js','/vendor/katex/katex.min.css'].includes(req.url)){res.writeHead(404);return res.end()}
      const type=req.url==='/'?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript';
      res.setHeader('Content-Type',font?'font/'+font[1]:type+'; charset=utf-8');
      res.end(fs.readFileSync(path.join(__dirname,req.url==='/'?'index.html':req.url.slice(1))));
    }catch(e){console.error(e.message);res.writeHead(503);res.end()}
  });
  app.on('close',()=>{disconnect();updates?.close()});
  return app.listen(port,'127.0.0.1');
}
if(require.main===module){
  const app=serve(indexer(home,project),18746,true);
  if(process.argv.includes('--desktop')){
    // Only a server launched by the desktop window owns this pipe.
    process.stdin.on('end',()=>{
      app.close();
      app.closeAllConnections();
    }).resume();
    app.on('error',()=>process.stdin.destroy());
  }
  const url='http://127.0.0.1:18746/';
  const open=()=>require('node:child_process').spawn('explorer.exe',[url],{windowsHide:true});
  app.on('listening',()=>{
    console.log('Atlas: '+url+'   Ctrl+C to stop');
    if(process.argv.includes('--open'))open();
  });
  app.on('error',async e=>{
    if(e.code==='EADDRINUSE'&&process.argv.includes('--open')){
      const r=await fetch(url+'api',{redirect:'error'});
      if(r.ok&&Array.isArray((await r.json()).items)){open();return}
    }
    console.error(e);process.exitCode=1;
  });
}
module.exports={parse,indexer,serve,home,project};
