'use strict';
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {zstdDecompressSync}=require('node:zlib');
const config=require('./config');
const {home,root:project}=config;
const {sidebar,clean}=require('./sidebar');
const {registry,context,contains,norm}=require('./projects');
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
function indexer(base,root,settings=config){
  const cache=new Map();
  const folder=path.resolve(root,settings.reportFolder||'.');
  function scan(){
    const db=new DatabaseSync(path.join(base,'state_5.sqlite'),{readOnly:true});
    let threads,membership;
    try{
      if(settings.projectKey)membership=sidebar(db,settings);
      threads=db.prepare('SELECT id,cwd,name,rollout_path,source'+(membership?.column||'')+' FROM threads').all();
    }finally{db.close()}
    const items=[],errors=[];
    for(const t of threads){
      if(membership){
        if(membership.owner(t)!==settings.projectKey)continue;
      }else if(!t.cwd||!contains(root,t.cwd)||/subagent/i.test(t.source)||
        settings.exclude.includes(t.id)||!/^[a-f0-9-]{36}$/i.test(t.id))continue;
      try{
        let file=clean(t.rollout_path);
        if(!['sessions','archived_sessions'].some(d=>contains(path.join(base,d),file)))throw Error('path');
        if(!fs.existsSync(file))file+='.zst';
        const stat=fs.statSync(file), sig=[file,stat.size,stat.mtimeMs].join('|');
        let entry=cache.get(t.id);
        if(entry?.sig!==sig){
          const raw=fs.readFileSync(file);
          entry={sig,rows:parse((file.endsWith('.zst')?zstdDecompressSync(raw):raw).toString('utf8'))};
          cache.set(t.id,entry);
        }
        if(entry.rows.length)items.push({id:t.id,cwd:t.cwd,name:t.name||entry.rows[0].q.replace(/^# Files[\s\S]*?## My request.*?\n/,'').slice(0,42)||'未命名会话',rows:entry.rows});
      }catch{errors.push(t.id.slice(-8))}
    }
    const reports={};
    const files=new Set();
    for(const t of items)for(const row of t.rows){
      if(!row.a.includes('visualize'))continue;
      const link=[...row.a.matchAll(/\]\(([^)\n]+\/README\.md)\)/gi)]
        .map(x=>clean(x[1])).find(p=>norm(path.dirname(path.dirname(p)))===norm(folder));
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
  scan.folder=settings.reportFolder?folder:null;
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
    watch(base,false,/^((?:state_5|\.codex-global-state)\.sqlite(?:-wal)?|\.codex-global-state\.json|session_index\.jsonl)$/i);
    for(const name of ['sessions','archived_sessions']){
      const dir=path.join(base,name);
      if(fs.existsSync(dir))watch(dir,true,/\.jsonl(?:\.zst)?$/i);
    }
  }catch(err){stop();throw err}
  return stop;
}
function channel(scan,options,release){
  const updates=options?require('./sync').queue(()=>clients.size?publish():idle(),options):null;
  let current='',version=0;
  updates?.configure(options.project.auto,false);
  const clients=new Set();
  let stop,lastSent='',retry;
  function disconnect(){
    stop?.();stop=null;clearTimeout(retry);
    for(const client of clients)client.end();
    clients.clear();lastSent='';
  }
  function idle(){
    updates?.configure(options.project.auto,false);
    if(!updates?.running)release();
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
  return {
    events(res){
      if(!stop)stop=monitor(scan,()=>publish(),()=>{disconnect();idle()});
      clients.add(res);
      updates?.configure(options.project.auto,true);
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'});
      res.on('close',()=>{
        if(clients.delete(res)&&!clients.size){disconnect();idle()}
      });
      publish(res);
    },
    api(req,res){
      snapshot();
      const tag='"'+process.pid+'-'+(options?.project.id||'local')+'-'+version+'"';
      res.setHeader('ETag',tag);
      if(req.headers['if-none-match']===tag){res.writeHead(304);return res.end()}
      res.setHeader('Content-Type','application/json; charset=utf-8');res.end(current);
    },
    retry(){updates?.retry()},
    refresh(){
      updates.configure(options.project.auto,clients.size>0);
      if(clients.size)publish();
    },
    close(){disconnect();updates?.close()}
  };
}
function serve(scan,port,live=false,settings=config,storage){
  const projects=live?registry(settings,storage):null;
  const channels=new Map();
  function open(id){
    if(channels.has(id))return channels.get(id);
    const entry=projects?.get(id);
    const source=entry?indexer(settings.home,entry.settings.root,entry.settings):scan;
    const ch=channel(source,entry?context(entry):null,()=>{
      if(channels.get(id)===ch){channels.delete(id);ch.close()}
    });
    channels.set(id,ch);
    return ch;
  }
  function json(res,value){
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.end(JSON.stringify(value));
  }
  const app=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    const host='127.0.0.1:'+app.address().port;
    const post=req.method==='POST'&&projects&&req.headers.origin==='http://'+host&&req.headers['sec-fetch-site']==='same-origin';
    if((req.method!=='GET'&&!post)||req.headers.host!==host||
       (req.headers.origin&&req.headers.origin!=='http://'+host)||
       ['cross-site','same-site'].includes(req.headers['sec-fetch-site'])){
      res.writeHead(403);return res.end();
    }
    try{
      const {pathname,searchParams}=new URL(req.url,'http://'+host);
      if(!post&&projects&&pathname==='/projects')return json(res,projects.discover());
      const id=searchParams.get('project')??(pathname==='/api'||pathname==='/events'||post?projects?.primary:null);
      if(post||pathname==='/events'||pathname==='/api'){
        if(projects&&!projects.get(id))projects.discover();
        if(projects&&!projects.get(id)){res.writeHead(404);return res.end()}
        if(post){
          if(pathname==='/retry'){channels.get(id)?.retry();res.writeHead(204);return res.end()}
          if(pathname!=='/settings'){res.writeHead(404);return res.end()}
          let body='';
          req.setEncoding('utf8');
          for await(const chunk of req){
            body+=chunk;
            if(body.length>64000){res.writeHead(413);return res.end()}
          }
          let ok=false;
          try{ok=projects.update(id,JSON.parse(body))}catch(err){if(!(err instanceof SyntaxError||err instanceof TypeError))throw err}
          if(!ok){res.writeHead(400);return res.end()}
          channels.get(id)?.refresh();
          res.writeHead(204);return res.end();
        }
        const ch=open(id);
        if(pathname==='/events')return ch.events(res);
        return ch.api(req,res);
      }
      if(pathname==='/')req.url='/';
      const font=req.url.match(/^\/vendor\/katex\/fonts\/KaTeX_[A-Za-z0-9-]+\.(woff2?|ttf)$/);
      if(!font&&!['/','/app.js','/map.js','/rules.js','/map.css','/vendor/markdown-it.min.js','/vendor/katex/katex.min.js','/vendor/katex/katex.min.css'].includes(req.url)){res.writeHead(404);return res.end()}
      const type=req.url==='/'?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript';
      res.setHeader('Content-Type',font?'font/'+font[1]:type+'; charset=utf-8');
      res.end(fs.readFileSync(path.join(__dirname,req.url==='/'?'index.html':req.url.slice(1))));
    }catch(e){console.error(e.message);res.writeHead(503);res.end()}
  });
  app.on('close',()=>{for(const ch of channels.values())ch.close()});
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
  const open=()=>require('node:child_process').spawn(process.platform==='darwin'?'/usr/bin/open':'explorer.exe',[url],{windowsHide:true});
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
