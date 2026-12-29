'use strict';
// Codex selections use rendered text offsets, while the stored answer is Markdown.
function normalized(s){
 const positions=[];let text='';
 for(let i=0;i<s.length;i++){
  if(/[\s#*|~_\x60-]/.test(s[i]))continue;
  positions.push(i);text+=s[i];
 }
 return {text,positions};
}
function locate(rows,k,quote){
 const needle=normalized(quote).text;
 if(!needle)return null;
 let found=null;
 for(let i=k-1;i>=0;i--){
  const {text,positions}=normalized(rows[i].a);
  const at=text.indexOf(needle);
  if(at<0)continue;
  if(found||text.indexOf(needle,at+1)>=0)return null;
  found={k:i,start:positions[at],end:positions[at+needle.length-1]+1};
 }
 return found;
}
const marker=/:codex-annotation\{([^}]*)\}/g;
function splitNotes(rows,k){
 const {q,a}=rows[k];
 if(q.startsWith('# Diff comments:')){
  return q.split(/^## User Comment \d+\s*$/m).slice(1).map((block,i)=>{
   const title=block.match(/^Annotation target: (.+)$/m)?.[1]||block.match(/^File: (.+)$/m)?.[1]||'文件批注';
   const comment=block.split(/^Comment:\s*$/m)[1]?.split(/^## My request:/m)[0].trim()||'';
   return {n:i+1,title,quote:title,comment,answer:''};
  });
 }
 const match=q.match(/<response-annotations>([\s\S]*?)<\/response-annotations>/);
 if(!match)return [];
 let notes;
 try{notes=JSON.parse(match[1])}catch{return []}
 if(!Array.isArray(notes))return [];
 const heads=[...a.matchAll(/^#{1,6}[ \t]+(.+)$/gm)];
 const marks=[...a.matchAll(marker)].map(m=>{
  const head=heads.findLast(h=>h.index<m.index&&!a.slice(h.index+h[0].length,m.index).trim());
  return {id:m[1].match(/\bid="([^"]+)"/)?.[1],n:Number(m[1].match(/index="(\d+)"/)?.[1]),
   start:head?.index??m.index,body:m.index+m[0].length,title:head?.[1],level:head?.[0].indexOf(' ')};
 });
 return notes.map((note,i)=>{
  const mark=marks.find(m=>note.id&&m.id===note.id)||marks.find(m=>m.n===i+1&&(!m.id||!note.id));
  const next=mark&&marks.find(m=>m.start>mark.start);
  const heading=mark?.level&&heads.find(h=>h.index>mark.body&&h[0].indexOf(' ')<=mark.level);
  const answer=mark?a.slice(mark.body,Math.min(next?.start??a.length,heading?.index??a.length)).trim():'';
  return {n:i+1,start:mark?.start,end:Math.min(next?.start??a.length,heading?.index??a.length),heading:mark?.title,title:mark?.title||note.annotation||note.text,quote:note.text||'',comment:note.annotation||'',
    answer,source:locate(rows,k,note.text||'')};
 });
}
function promptText(raw){
 return raw.replace(/<image>[\s\S]*?<\/image>/g,'[图片]').replace(/# Response annotations:[\s\S]*?<response-annotations>([\s\S]*?)<\/response-annotations>/g,(_,s)=>{
  try{return JSON.parse(s).map(a=>'引用　'+a.text+'\n批注　'+(a.annotation||'')).join('\n')}catch{return s}
 }).trim();
}
function installMath(md){
 // Parse before Markdown consumes backslashes and subscripts. Code tokens stay literal.
 const pairs=new Map([['\\[','\\]'],['\\(','\\)'],['$$','$$'],['$','$']]);
 md.inline.ruler.before('escape','math',(state,silent)=>{
  const {src,pos,posMax}=state;
  if(src[pos]!=='\\'&&src[pos]!=='$')return false;
  const open=src.startsWith('$$',pos)||src[pos]==='\\'?src.slice(pos,pos+2):'$';
  const close=pairs.get(open),start=pos+open.length;
  if(!close||open==='$'&&/\s/.test(src[start]))return false;
  let end=start;
  while((end=src.indexOf(close,end))!==-1&&end+close.length<=posMax){
   let slash=end;
   while(slash>start&&src[slash-1]==='\\')slash--;
   if((end-slash)%2){end++;continue}
   const tex=src.slice(start,end).trim();
   if(!tex||open==='$'&&(/\s/.test(src[end-1])||/\d/.test(src[end+1])||tex.includes('\n')))return false;
   if(!silent){
    const token=state.push('math','',0);
    token.content=tex;
    token.markup=open;
   }
   state.pos=end+close.length;
   return true;
  }
  return false;
 });
 md.renderer.rules.math=(tokens,i)=>{
  const {content,markup}=tokens[i];
  try{
   return window.katex.renderToString(content,{displayMode:markup==='\\['||markup==='$$',
    trust:false,maxSize:20,maxExpand:1000,strict:'ignore'});
  }catch{
   return md.utils.escapeHtml(markup+content+pairs.get(markup));
  }
 };
}
function markdownView(){
 if(!window.markdownit)return (el,text)=>{el.textContent=text};
 const md=window.markdownit({html:false,breaks:true,linkify:false});
 installMath(md);
 md.validateLink=url=>/^https?:\/\//i.test(url);
 md.renderer.rules.image=(tokens,i)=>md.utils.escapeHtml(tokens[i].content||'[图片]');
 return (el,text,quote)=>{
  el.innerHTML=md.render(text);
  for(const a of el.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer'}
  for(const table of el.querySelectorAll('table')){
   const wrap=document.createElement('div');wrap.className='table-wrap';table.replaceWith(wrap);wrap.append(table);
  }
  if(!quote)return;
  const hay=normalized(el.textContent),needle=normalized(quote).text;
  const at=hay.text.indexOf(needle);
  if(!needle||at<0||hay.text.indexOf(needle,at+1)>=0)return false;
  const start=hay.positions[at],end=hay.positions[at+needle.length-1]+1;
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];
  while(walk.nextNode())nodes.push(walk.currentNode);
  let offset=0;
  for(const node of nodes){
   const s=node.data,l=Math.max(0,start-offset),r=Math.min(s.length,end-offset);offset+=s.length;
   if(l>=r||!s.slice(l,r).trim())continue;
   const highlight=document.createElement('mark');highlight.textContent=s.slice(l,r);
   node.replaceWith(s.slice(0,l),highlight,s.slice(r));
  }
  return true;
 };
}
const states=['已完成','待完成','待优化','已讨论'];
function bundles(refs){
 const map=new Map();
 for(const r of refs){
  const key=JSON.stringify([r.m.key,r.part,r.n.id]);
  if(!map.has(key))map.set(key,{...r,rows:[]});
  const group=map.get(key);
  group.rows.push(r.e);
  if(r.e.main)group.e=r.e;
 }
 return [...map.values()];
}
const shared='公共知识',uncertain='待归类',pendingTree='待识别';
function forestView(items,prefs){
 const results=[],counts=new Map(),pins=prefs.treePins||{};
 const aliases=new Map(prefs.treeAliases||[]);
 const resolve=e=>pins[e.resultId]===''?e.tree||pendingTree:pins[e.resultId]||aliases.get(e.tree)||e.tree||pendingTree;
 for(const t of items)for(const row of t.rows)for(const e of row.review?.entries||[]){
  const tree=resolve(e);
  results.push({tree,e,title:t.name,time:row.time,digest:row.digest});
  counts.set(tree,(counts.get(tree)||0)+1);
 }
 const scoped=counts.size>1||!counts.has(pendingTree);
 const filter=counts.size>1&&counts.has(prefs.filter)?prefs.filter:'';
 const single=filter||(counts.size===1&&![shared,uncertain].some(x=>counts.has(x))?[...counts.keys()][0]:'');
 const visible=name=>!filter||name===filter||name===shared&&![uncertain,pendingTree].includes(filter);
 const view=items.map(t=>({...t,rows:t.rows.map(row=>{
  if(!row.review)return {...row,excluded:!!filter};
  const entries=[],quotes=[];
  for(const e of row.review.entries){
   const tree=resolve(e);
   if(!visible(tree))continue;
   const prefix=scoped?tree+' > ':'';
   const path=prefix+e.path;
   entries.push({...e,tree,prefix,base:e.path,path,rank:prefix?[null,...(e.rank||[])]:e.rank});
   if(row.review.quotes?.[e.path])quotes.push([path,row.review.quotes[e.path]]);
  }
  return {...row,excluded:!entries.length,review:{...row.review,entries,quotes:Object.fromEntries(quotes)}};
 })}));
 return {view,results,counts,filter,single,scoped};
}
// Project an explicit outline independently of automatic tree and path overrides.
function ruleView(items,paths,pins){
 const results=[],allowed=new Set(paths);
 const view=items.map(t=>({...t,rows:t.rows.map(row=>{
  const entries=[],quotes={};
  const source=row.review?.entries||[{resultId:'raw:'+row.digest,summary:row.q.slice(0,120),part:0,state:'已讨论',path:''}];
  for(const e of source){
   const pin=pins[e.resultId]||pins['raw:'+row.digest];
   const dest=allowed.has(pin)?pin:allowed.has(e.path)?e.path:'';
   results.push({e,dest,title:t.name,q:row.q,time:row.time});
   if(!dest)continue;
   entries.push({...e,path:dest,base:dest,prefix:'',tree:'',rank:undefined,assignedFrom:allowed.has(pin)?e.path||'待归类':undefined});
   if(row.review?.quotes?.[e.path])quotes[dest]=row.review.quotes[e.path];
  }
  return {...row,review:entries.length?{...row.review,entries,quotes,source:row.review?.source||'manual'}:null};
 })}));
 return {view,results,counts:new Map(),filter:'',single:'',scoped:false};
}


function projectTree(items,edits={},assign={},template=null){
 const all=[],nodes=new Map(),byKey=new Map();
 function ensure(route,rank=[]){
  const parts=route.split(' > ');
  let id='',parent=null;
  for(const [i,label] of parts.entries()){
   id=parent?parent+' > '+label:label;
   if(!nodes.has(id))nodes.set(id,{id,label,parent,refs:[],choices:[],state:3});
   if(rank[i]!=null)nodes.get(id).rank=rank[i];
   parent=id;
  }
  return nodes.get(id);
 }
 if(template)template.forEach((route,i)=>{
  const n=ensure(route);
  n.target=true;
  for(let p=n;p;p=nodes.get(p.parent))p.rank=Math.min(p.rank??Infinity,i);
 });
 for(const thread of items)thread.rows.forEach((row,k)=>{
  const m={...row,thread,k,key:thread.id+'.'+k,q:promptText(row.q),notes:splitNotes(thread.rows,k),links:[],refs:[]};
  all.push(m);byKey.set(m.key,m);
 });
 all.sort((a,b)=>b.time.localeCompare(a.time));
 for(const m of all){
  for(const p of m.notes)if(p.source)byKey.get(m.thread.id+'.'+p.source.k).links.push({m,p});
  const entries=m.review?.entries||[];
  for(const original of entries){
   const legacy=m.digest+':'+(original.base||original.path)+':'+original.part;
   const assigned=assign[original.resultId]??assign[legacy];
   const pin=assigned?(original.prefix||'')+assigned:'';
   const e=pin?{...original,path:pin,assignedFrom:original.path}:original;
   const n=ensure(e.path,pin?[]:e.rank),part=m.notes[e.part-1]?e.part:0;
   const ref={m,e,n,part};
   if(e.prefix)n.tree=e.tree;
   n.refs.push(ref);m.refs.push(ref);
   if(e.decision&&m.q.includes(e.decision)&&!n.choices.some(d=>d.text===e.decision))n.choices.push({m,text:e.decision});
  }
  for(const [route,text] of Object.entries(m.review?.quotes||{})){
   if(text&&m.q.includes(text))ensure(route).choices.push({m,text});
  }
 }
 for(const n of nodes.values()){
  const edit=edits[n.id]||{},ref=n.refs[0];
  n.group=!ref;n.label=edit.label||n.label;
  if(nodes.has(edit.parent)&&!edit.parent.startsWith(n.id+' > ')&&edit.parent!==n.id){
   let candidate=nodes.get(edit.parent);
   while(candidate&&candidate!==n)candidate=nodes.get(candidate.parent);
   if(!candidate)n.parent=edit.parent;
  }
  if(!ref)continue;
  n.state=edit.stateAt>=ref.m.time?edit.state:Math.max(0,states.indexOf(ref.e.state));
  n.bundles=bundles(n.refs);
  const head=n.bundles[0].e;
  n.summary=head.goalSummary||head.summary;
  n.main=n.refs.some(r=>r.e.main);
  n.primary=n.refs.find(r=>r.m.a)||ref;
  n.goal=n.refs.find(r=>r.e.main)||n.primary;
  n.stage=n.refs.find(r=>r.e.primary)?.e;
 }
 const ordered=new Map([...nodes].sort(([,a],[,b])=>(a.rank??Infinity)-(b.rank??Infinity)||a.label.localeCompare(b.label,'zh-CN',{numeric:true})));
 return {all:all.filter(m=>!m.excluded),nodes:ordered,byKey};
}
function goalPath(value,known=[]){
 const path=value.split(/[>›＞]/).map(p=>p.trim()).filter(Boolean).join(' > ');
 if(!path||known.includes(path))return path;
 const matches=known.filter(x=>x.endsWith(' > '+path));
 return matches.length===1?matches[0]:path;
}
async function projectMenu($){
 const picker=$('projectPicker'),dialog=$('projectDialog');
 let active,legacyId,projects;
 function populate(){
  const names=new Set(),duplicates=new Set();
  for(const p of projects){if(names.has(p.name))duplicates.add(p.name);names.add(p.name)}
  picker.replaceChildren();
  for(const cloud of [false,true]){
   const group=document.createElement('optgroup');
   group.label=cloud?'侧栏缓存 · 仅本地会话':'Codex 项目';
   for(const p of projects.filter(p=>p.cloud===cloud)){
    const label=duplicates.has(p.name)?p.name+' · '+(p.root||'云端'):p.name;
    const option=new Option(label+' · '+p.count,p.id);
    option.title=p.roots.join(' · ')||'仅有侧栏元数据';group.append(option);
   }
   if(group.childElementCount)picker.append(group);
  }
  picker.value=active.id;picker.title=active.roots.join(' · ')||active.name;
  document.title=active.name+' · Codex Atlas';
  $('projectSettings').title=active.auto?'自动补审已开启':'自动补审已关闭';
  picker.disabled=$('projectSettings').disabled=false;
 }
 async function refresh(){
  const response=await fetch('/projects');
  if(!response.ok)throw Error('无法读取 Codex 项目');
  const list=await response.json();
  const requested=active?.id||new URLSearchParams(location.search).get('project')||localStorage.getItem('atlas.active');
  legacyId=list.legacy;projects=list.projects;
  if(!projects.length){
   if(active){location.replace('/');return false}
   picker.replaceChildren(new Option('暂无 Codex 项目'));
   picker.disabled=$('projectSettings').disabled=true;
   $('status').textContent='请先在 Codex 中创建项目，再点击 ↻';
   return false;
  }
  const selected=projects.find(p=>p.id===requested)||projects.find(p=>p.id===list.primary);
  if(active&&selected.id!==active.id){location.replace('/?project='+selected.id);return false}
  active=selected;
  localStorage.setItem('atlas.active',active.id);
  history.replaceState(null,'','/?project='+active.id+location.hash);
  populate();return true;
 }
 async function load(){
  $('refreshProjects').disabled=true;
  try{return await refresh()}
  catch{ $('status').textContent='无法读取项目，请检查 Codex 数据目录后点击 ↻';return false }
  finally{$('refreshProjects').disabled=false}
 }
 $('refreshProjects').onclick=()=>location.reload();
 if(!await load())return;
 $('refreshProjects').onclick=load;
 picker.onchange=()=>location.replace('/?project='+picker.value);
 function preview(){
  const manual=$('explicitMode').checked;
  $('ruleFields').hidden=!manual;$('modelHint').hidden=manual;
  $('projectError').textContent='';
  if(!manual)return true;
  try{
   const paths=parseTreeRules($('treeRules').value);
   const lines=[],seen=new Set();
   for(const path of paths){
    const parts=path.split(' > ');
    parts.forEach((part,i)=>{
     const key=parts.slice(0,i+1).join(' > ');
     if(!seen.has(key))lines.push('  '.repeat(i)+(i?'└ ':'')+part);
     seen.add(key);
    });
   }
   $('rulePreview').textContent=lines.join('\n');return true;
  }catch(err){$('rulePreview').textContent=err.message;return false}
 }
 $('modelMode').onchange=$('explicitMode').onchange=$('treeRules').oninput=preview;
 $('sampleRules').onclick=()=>{
  $('treeRules').value='课程一：定义、方法、为什么、改进\n课程二：概念、公式、例题';preview();
 };
 $('extractRules').onclick=()=>{
  const suggestion=suggestedTreeRules($('projectGoal').value)||suggestedTreeRules($('extractRules').firstQuestion||'');
  if(!suggestion){$('rulePreview').textContent='没有找到明确的并列栏目。可手动填写「课程一：定义、方法、为什么、改进」。';return}
  $('treeRules').value=suggestion;preview();
 };
 $('ruleSetup').onclick=()=>{
  $('projectSettings').click();
  if(!active.rulesChosen&&$('ruleSetup').dataset.suggestion){
   $('explicitMode').checked=true;
   $('treeRules').value=$('ruleSetup').dataset.suggestion;
   preview();
  }
  $('ruleBox').scrollIntoView({block:'nearest'});
 };


 $('projectSettings').onclick=()=>{
  $('projectName').value=active.name;$('projectRoot').textContent=active.roots.join(' · ')||'侧栏缓存项目，仅读取本机已有会话。';
  $('projectGoal').value=active.goal;$('projectAuto').checked=active.auto;
  $('modelMode').checked=active.treeMode!=='explicit';$('explicitMode').checked=active.treeMode==='explicit';
  $('treeRules').value=active.treeRules||'';
  preview();dialog.showModal();
 };
 $('projectCancel').onclick=()=>dialog.close();
 $('projectForm').onsubmit=async e=>{
  e.preventDefault();
  if(!preview()){$('treeRules').focus();return}
  const next={treeMode:$('explicitMode').checked?'explicit':'model',treeRules:$('treeRules').value,name:$('projectName').value.trim(),goal:$('projectGoal').value.trim(),auto:$('projectAuto').checked};
  if(!next.name||!next.goal){$('projectError').textContent='请填写名称和目标';return}
  $('projectSave').disabled=true;
  try{
   const response=await fetch('/settings?project='+active.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
   if(!response.ok)throw Error();
   Object.assign(active,next,{rulesChosen:true});populate();dialog.close();
  }catch{$('projectError').textContent='保存失败，请检查本地服务后重试'}
  finally{$('projectSave').disabled=false}
 };
 return {id:active.id,legacyId,cloud:active.cloud,get rulesChosen(){return active.rulesChosen}};
}
async function start(){
 const date=value=>new Date(value).toLocaleString('zh-CN',{hour12:false});
 const $=id=>document.getElementById(id);
 const picker=$('atlasView');
 const savedView=localStorage.getItem('atlas.view');
 const view=['tree','graph'].includes(savedView)?savedView:'outline';
 document.body.dataset.view=picker.value=view;
 picker.onchange=()=>{
  localStorage.setItem('atlas.view',picker.value);
  // Reload only the UI. Keep the current project and enter its overview.
  history.replaceState(null,'',location.pathname+location.search);
  location.reload();
 };
 if(view==='outline'){
  $('pages').before($('ruleBar'));
 }else{
  $('atlasHome').textContent=view==='graph'?'关系图':'层级树';
  $('backMap').textContent=view==='graph'?'← 返回关系图':'← 返回树';
 }
 const desktop=window.chrome?.webview||window.webkit?.messageHandlers?.atlas;
 if(desktop){
  document.body.classList.add('desktop');
  $('closeMap').onclick=()=>desktop.postMessage('close');
  $('toggleTree').onclick=()=>{
   const hidden=document.body.classList.toggle('reading');
   $('toggleTree').textContent=hidden?'显示目录':'收起目录';
  };
 }
 const workspace=await projectMenu($);
 if(!workspace)return;
 const suffix='?project='+workspace.id;
 const legacy='atlas.semantic.v1',key=legacy+'.'+workspace.id;
 if(workspace.id===workspace.legacyId&&!localStorage.getItem(legacy+'.owner')){
  const old=localStorage.getItem(legacy);
  if(old&&!localStorage.getItem(key))localStorage.setItem(key,old);
  localStorage.setItem(legacy+'.owner',workspace.id);
 }
 const prefs=JSON.parse(localStorage.getItem(key)||'{}');
 const edits=prefs.edits??={},overrides=prefs.goalEdits??={},assign=prefs.assign??={};
 const save=()=>localStorage.setItem(key,JSON.stringify(prefs));
 const closed=new Set(prefs.closed||[]);
 const markdown=markdownView();
 let nodes=new Map(),all=[],byKey=new Map(),data,focus=null,selected='',part=0,origin=null,mode=prefs.mode||'full',current=null,progress=null,first=true;
 function button(parent,label,fn,active=false){
  const b=document.createElement('button');b.textContent=label;b.onclick=fn;b.classList.toggle('active',active);parent.append(b);return b;
 }
 function parents(n){
  const out=[];while(n&&!out.includes(n)){out.unshift(n);n=nodes.get(n.parent)}return out;
 }
 let elapsedTimer,forest;
 const progressPrefs=()=>forest.filter?(prefs.treeProgress??={})[JSON.stringify(forest.filter)]??={}:prefs;
 const inbox=$('ruleInbox'),rulePins=prefs.rulePins??={};
 let rules=null;
 function fillInbox(){
  const list=$('inboxRows');list.replaceChildren();
  const query=$('inboxQuery').value.toLowerCase().trim();
  const matches=forest.results.filter(r=>(!$('onlyPending').checked||!r.dest)&&
    (!query||(r.title+r.q+r.e.summary+r.dest).toLowerCase().includes(query)));
  if(!matches.length){list.textContent='没有符合条件的记录';return}
  let cursor=0;
  function more(){
   const end=Math.min(cursor+30,matches.length);
   for(;cursor<end;cursor++){
    const {e,dest,title,time}=matches[cursor];
    const box=document.createElement('label'),info=document.createElement('small'),pick=document.createElement('select');
    info.textContent=title+' · '+date(time);box.append(info,document.createTextNode(e.summary),pick);
    pick.add(new Option('恢复自动归类',''));
    for(const path of rules)pick.add(new Option(path,path));
    pick.value=dest;
    pick.onchange=()=>{
     if(pick.value)rulePins[e.resultId]=pick.value;else delete rulePins[e.resultId];
     save();rebuild();render();
    };
    list.append(box);
   }
   if(cursor<matches.length)button(list,'显示更多',e=>{e.target.remove();more()});
  }
  more();
 }
 $('inboxButton').onclick=()=>{
  $('onlyPending').checked=forest.results.some(r=>!r.dest);
  $('inboxQuery').value='';fillInbox();inbox.showModal();
 };
 $('inboxClose').onclick=()=>inbox.close();
 $('inboxQuery').oninput=$('onlyPending').onchange=fillInbox;


 function rebuild(){
  const previousRules=rules;
  rules=data.sync?.rulePaths||null;
  if(first||!$('extractRules').firstQuestion){
   const firstRow=data.items.flatMap(t=>t.rows).sort((a,b)=>a.time.localeCompare(b.time))[0];
   $('extractRules').firstQuestion=firstRow?.q||'';
  }
  if(JSON.stringify(previousRules)!==JSON.stringify(rules)){
   focus=null;selected='';origin=null;part=0;mode=rules?'full':prefs.mode||'full';
   for(const dialog of [inbox,$('editor'),$('forestDialog'),$('goalDialog')])if(dialog.open)dialog.close();
  }
  forest=rules?ruleView(data.items,rules,rulePins):forestView(data.items,prefs);
  const suggestion=workspace.rulesChosen?'':suggestedTreeRules(data.sync?.goal||'')||suggestedTreeRules($('extractRules').firstQuestion);
  $('ruleSetup').dataset.suggestion=suggestion;
  $('ruleSetup').textContent=rules?'我指定的目录':suggestion?'发现目录规则 · 查看':'建树规则 · 模型决定';
  $('inboxButton').hidden=!rules;
  if(rules){
   const count=forest.results.filter(r=>!r.dest).length;
   $('inboxButton').textContent=count?'待归类 · '+count:'管理归类';
   if(inbox.open)fillInbox();
  }
  for(const id of ['forestBar','goalMode','manageGoal','fullMode'])$(id).hidden=!!rules;
  const picker=$('treePicker');
  picker.hidden=forest.counts.size<2;
  picker.replaceChildren(new Option('全部子项目',''));
  for(const [name,count] of forest.counts)picker.add(new Option(name+' · '+count,name));
  picker.value=forest.filter;
  $('manageTrees').disabled=!forest.results.length;
  const previous=nodes;
  ({nodes,all,byKey}=rules?projectTree(forest.view,{},{},rules):projectTree(forest.view,edits,assign));
  // Carry existing edits across first classification and subsequent moves.
  const oldPaths=new Map();
  for(const n of previous.values())for(const r of n.refs)oldPaths.set(r.e.resultId,n.id);
  let changed=false;
  if(!rules&&!previousRules)for(const n of nodes.values())for(const {e} of n.refs){
   const before=previous.get(oldPaths.get(e.resultId));
   const base=n.id.slice(e.prefix.length);
   const old=before?before.id:(!prefs.migrated?.[e.resultId]&&base);
   if(!old||old===n.id)continue;
   if(before&&before.tree===n.tree)continue;
   for(const map of [edits,overrides])if(Object.hasOwn(map,old)&&!Object.hasOwn(map,n.id)){
    const copy={...map[old]};
    if(copy.parent)copy.parent=e.prefix+(before?.tree?copy.parent.split(' > ').slice(1).join(' > '):copy.parent);
    map[n.id]=copy;changed=true;
   }
   if(prefs.progress===old){prefs.progress=n.id;changed=true}
   if(edits[old]||overrides[old])(prefs.migrated??={})[e.resultId]=true;
  }
  if(changed){save();({nodes,all,byKey}=projectTree(forest.view,edits,assign))}
  if(focus&&!nodes.has(focus)&&previous.has(focus))focus=byKey.get(selected)?.refs.at(-1)?.n.id||'all';
  const ownRefs=all.flatMap(m=>m.refs).filter(r=>!forest.filter||r.e.tree===forest.filter);
  const last=ownRefs.findLast(r=>r.m===ownRefs[0]?.m);
  const latest=last?.e.initialMain!==undefined?ownRefs.find(r=>r.e.progress)||last:last;
  const saved=progressPrefs();
  progress=latest&&(latest.m.time>(saved.progressAt||'')||saved.progress&&!nodes.has(saved.progress))?latest.n.id:saved.progress;
  if(!rules&&first&&!prefs.outlineVersion){
   for(const n of nodes.values())if(n.goal){
    const old=n.goal.e.sourcePath;
    if(old&&overrides[old]&&!overrides[n.id])overrides[n.id]=overrides[old];
   }
   prefs.outlineVersion=1;
   for(const n of nodes.values())if(n.group)closed.add(n.id);
   for(const n of parents(nodes.get(progress)))closed.delete(n.id);
   prefs.closed=[...closed];save();
  }
  $('assign').replaceChildren(new Option('自动归类',''));
  for(const n of nodes.values())if(rules?n.target:!n.group)$('assign').add(new Option(n.id,n.id));
  const reviewed=all.filter(m=>m.review),inline=reviewed.filter(m=>m.review.source==='codex-inline').length;
  $('audit').textContent='已归类 '+reviewed.length+' / '+all.length+' 轮 · 原生 '+inline+' · 补录 '+(reviewed.length-inline);
  $('audit').title='原生指 Codex 最终回复中的结构化记录，补录指 Codex CLI 审阅记录。';
  clearInterval(elapsedTimer);
  const status=$('status'),sync=data.sync;
  const parts=[new Set(all.map(m=>m.thread.id)).size+' 个会话'];
  if(data.errors.length)parts.push('读取失败 '+data.errors.join(', '));
  if(sync?.failed)parts.push('补录失败 '+sync.failed+' 轮');
  if(sync?.treeFailures)parts.push('分树失败 '+sync.treeFailures+' 项');
  if(sync?.reason)parts.push(sync.reason+(sync.blocked?'，队列已暂停':''));
  if(sync?.unsorted&&!sync.current?.sorting)parts.push((sync.auto?'待分树 ':'已暂停分树 ')+sync.unsorted+' 项');
  if(sync?.running)parts.push(sync.current?.sorting?'正在分树 '+sync.current.size+' 项':sync.current?'正在补录 '+sync.current.size+' 轮':'Codex 正在审阅');
  else if(sync?.waiting)parts.push((sync.auto?'待补录 ':'已暂停补录 ')+sync.waiting+' 轮');
  else if(parts.length===1)parts.push('监听中');
  status.textContent=parts.join(' · ');
  if(sync?.current){
   const elapsed=document.createElement('span');
   status.append(elapsed,' · 整批完成后更新');
   const tick=()=>{
    const seconds=Math.max(0,Math.floor((Date.now()-sync.current.startedAt)/1000));
    elapsed.textContent=' '+Math.floor(seconds/60)+'分'+seconds%60+'秒';
   };
   tick();elapsedTimer=setInterval(tick,1000);
  }
  if(!data.items.length&&!data.errors.length)$('status').textContent=workspace.cloud?'侧栏缓存 · 本机没有可读取的对话':'暂无本地会话 · 监听中';
  if(sync?.failed||sync?.treeFailures)button($('status'),'重试',async()=>{
   const res=await fetch('/retry'+suffix,{method:'POST'});
   if(!res.ok)$('status').textContent='重试未成功，请检查本地服务';
  });
 }
 function filterTree(name){
  prefs.filter=name;focus=null;selected='';origin=null;part=0;$('search').value='';
  save();rebuild();
  if(mode==='goal')switchMode(mode);
  else if(nodes.has(progress))locate();
  else render();
 }
 $('treePicker').onchange=()=>filterTree($('treePicker').value);
 const source=$('forestSource'),destination=$('destination'),resultList=$('resultList');
 function showResults(){
  resultList.replaceChildren();
  const query=$('forestQuery').value.toLowerCase().trim();
  for(const {tree,e,title,digest} of forest.results){
   if(source.value&&source.value!==tree)continue;
   if(!(tree+title+e.path+e.summary).toLowerCase().includes(query))continue;
   const label=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.value=e.resultId;
   box.checked=!!focus&&nodes.get(focus)?.refs.some(r=>r.e.resultId===e.resultId&&r.m.digest===digest&&r.m.key===selected);
   const small=document.createElement('small');small.textContent=title+' · '+e.path;
   label.append(box,' '+tree+' · '+e.summary,small);resultList.append(label);
  }
 }
 $('manageTrees').onclick=()=>{
  source.replaceChildren(new Option('全部成果',''));
  $('treeNames').replaceChildren();
  for(const name of new Set([...forest.counts.keys(),shared,uncertain])){
   if(forest.counts.has(name))source.add(new Option(name,name));
   if(name!==pendingTree)$('treeNames').append(new Option(name,name));
  }
  source.value=forest.filter;
  destination.value=$('forestQuery').value=$('forestError').textContent='';
  showResults();$('forestDialog').showModal();
 };
 source.onchange=$('forestQuery').oninput=showResults;
 $('checkResults').onclick=()=>{
  const list=[...resultList.querySelectorAll('input')],value=list.some(box=>!box.checked);
  for(const box of list)box.checked=value;
 };
 $('forestCancel').onclick=()=>$('forestDialog').close();
 $('forestForm').onsubmit=event=>{
  event.preventDefault();
  const chosen=new Set([...resultList.querySelectorAll(':checked')].map(b=>b.value));
  const reset=event.submitter===$('restoreTree'),name=destination.value.trim();
  if(!chosen.size){$('forestError').textContent='请先勾选成果';return}
  if(!reset&&(!name||name===pendingTree||/[>＞›]/.test(name))){$('forestError').textContent='请填写有效名称，不能包含路径分隔符';return}
  const pins=prefs.treePins??={},aliases=new Map(prefs.treeAliases||[]);
  for(const id of chosen)pins[id]=reset?'':name;
  // A complete merge also routes future results that still use the old model name.
  const from=source.value;
  if(!reset&&from&&from!==name&&![pendingTree,shared,uncertain].includes(from)&&
     forest.results.filter(r=>r.tree===from).every(r=>chosen.has(r.e.resultId))){
   for(const [key,value] of aliases)if(value===from)aliases.set(key,name);
   aliases.set(from,name);aliases.delete(name);
   prefs.treeAliases=[...aliases];
  }
  $('forestDialog').close();filterTree('');
 };
 function goalRows(){
  return [...nodes.values()].filter(n=>!n.group).map(n=>{
   const x=overrides[n.id]||{};
   const chain=parents(n);
   const prefix=n.goal.e.prefix||'';
   const fallback=chain.map(p=>data.sync.goalDefaults?.[p.id.slice(prefix.length)]).filter(Boolean).at(-1)||chain[prefix?1:0]?.label||n.label;
   const section=goalPath(x.section||n.goal.e.section||n.stage?.section||fallback,data.sync.goalSections)||fallback;
   return {id:n.id,n,label:x.label||n.goal.e.goalLabel||n.label,summary:x.brief||n.goal.e.goalSummary||n.goal.e.summary,section,
    displaySection:n.tree&&(!forest.single||forest.counts.has(shared))?prefix+section:section,
    order:x.order??n.stage?.order??500,include:x.include??!!n.main};
  }).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
 }
 function selectNode(id,ref){
  const n=nodes.get(id);if(!n)return;
  for(const x of parents(n))closed.delete(x.id);
  const r=ref||(mode==='goal'?n.goal:n.primary);
  if(r)choose(r.m,r.part,id);
  else{focus=id;selected='';part=0;origin=null;$('search').value='';render()}
  $('tree').querySelector('.active')?.scrollIntoView({block:'nearest'});
 }
 function choose(m,p=0,id=null,from=null){
  selected=m.key;part=p;origin=from;focus=id??(p?m.refs.find(r=>r.part===p)?.n.id:null)??m.refs.at(-1)?.n.id??'all';
  if(mode==='goal'){
   const row=goalRows().find(x=>x.include&&x.id===focus);
   row?.displaySection.split(' > ').forEach((_,i,a)=>closed.delete('goal:'+a.slice(0,i+1).join(' > ')));
  }
  $('search').value='';render();$('view').scrollTop=0;
  if(innerWidth<=760)$('view').scrollIntoView();
  if(origin)$('answer').querySelector('mark')?.scrollIntoView({block:'center'});
 }
 function locate(){
  const n=nodes.get(progress);if(!n)return;
  if(mode==='goal'&&!goalRows().some(r=>r.include&&r.id===progress))mode='full';
  selectNode(n.id,n.refs[0]);
 }
 $('locate').onclick=locate;
 function switchMode(value){
  mode=prefs.mode=value;save();
  const rows=goalRows().filter(x=>x.include);
  if(mode==='goal'&&!rows.some(x=>x.id===focus)&&rows.length)return selectNode((rows.find(x=>x.id===progress)||rows[0]).id);
  render();
 }
 $('fullMode').onclick=()=>switchMode('full');
 $('goalMode').onclick=()=>switchMode('goal');
 function tree(){
  const t=$('tree'),scroll=t.scrollTop;t.replaceChildren();
  $('fullMode').setAttribute('aria-pressed',String(mode==='full'));
  $('goalMode').setAttribute('aria-pressed',String(mode==='goal'));
  $('manageGoal').disabled=!nodes.size;$('locate').disabled=!nodes.has(progress);
  $('locate').title=progress||'';
  const chain=parents(nodes.get(progress));
  function badge(row,direct){
   const x=document.createElement('em');x.className='now'+(direct?' direct':'');x.append(icon(4),'当前');row.append(x);
  }
  function group(box,id){
   const d=document.createElement('details'),s=document.createElement('summary'),child=document.createElement('div');
   d.open=!closed.has(id);d.ontoggle=()=>{if(d.isConnected){d.open?closed.delete(id):closed.add(id);prefs.closed=[...closed];save()}};
   d.append(s,child);box.append(d);return [s,child];
  }
  function leaf(container,n,label,summary){
   const b=button(container,label,e=>{e.preventDefault();selectNode(n.id)},focus===n.id);
   b.prepend(icon(n.state));b.title=summary||label;b.setAttribute('aria-label',label+'，'+states[n.state]);
   if(!rules)b.oncontextmenu=e=>{e.preventDefault();edit(n)};
   if(chain.includes(n)&&(mode==='full'||n.id===progress))badge(b,n.id===progress);
  }
  if(mode==='goal'){
   const note=document.createElement('p');note.className='goal-note';note.textContent=forest.filter||data.sync.goal.split('。')[0];t.append(note);
   const groups=new Map(),rows=goalRows().filter(x=>x.include);
   const currentSection=rows.find(x=>x.id===progress)?.displaySection;
   for(const row of rows){
    let parent=t,path='';
    for(const label of row.displaySection.split(' > ')){
     path=path?path+' > '+label:label;
     if(!groups.has(path)){
      const [head,items]=group(parent,'goal:'+path);head.textContent=label;
      if(currentSection===path||currentSection?.startsWith(path+' > '))badge(head,false);
      groups.set(path,items);
     }
     parent=groups.get(path);
    }
   }
   for(const row of rows){
    const box=document.createElement('section'),parent=groups.get(row.displaySection);
    parent.insertBefore(box,parent.querySelector(':scope > details'));
    leaf(box,row.n,row.label,row.summary);
   }
   if(!rows.some(r=>r.id===progress))button(t,'当前研究在完整树中 ↗',locate);
  }else{
   for(const [key,label] of [['all',forest.filter?'相关对话':'全部对话'],['waiting',(forest.counts.has(uncertain)?'待补审':'待归类')+' · '+all.filter(m=>!m.review).length]])
    button(t,label,()=>{focus=key;part=0;origin=null;selected='';$('search').value='';render()},focus===key);
   const children=new Map();
   for(const n of nodes.values()){
    if(!children.has(n.parent))children.set(n.parent,[]);
    children.get(n.parent).push(n);
   }
   function draw(box,id){
    for(const n of children.get(id)||[]){
     if(rules&&n.group&&!children.has(n.id)){button(box,n.label+' · 暂无记录',()=>{}).disabled=true;continue}
     if(children.has(n.id)||n.group){
      const [head,inner]=group(box,n.id);
      if(n.group){
       head.textContent=n.label;
       if(!n.parent&&forest.scoped)head.textContent+=' · '+forest.counts.get(n.id);
       if(chain.includes(n))badge(head,false)
      }
      else leaf(head,n,n.label,n.summary);
      draw(inner,n.id);
     }else{
      const holder=document.createElement('section');box.append(holder);leaf(holder,n,n.label,n.summary);
     }
    }
   }
   draw(t,forest.scoped&&forest.single&&!nodes.has(shared)?forest.single:null);
  }
  t.scrollTop=scroll;
 }
 const colors=['#78c99a','#aaa','#edac62','#bba0ec','#83b6ff'];
 const paths=['M5 12l4 4L19 6','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0','M4 8h11m4 0h1M4 16h2m4 0h10M19 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 16a2 2 0 1 1-4 0 2 2 0 1 1 4 0','M6 4h12q3 0 3 3v8q0 3-3 3h-8l-5 3v-3q0-3-2-3V7q0-3 3-3Z M8 11h8','M3 12h17m-7-7 7 7-7 7'];
 function icon(i){
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
  el.setAttribute('viewBox','0 0 24 24');el.setAttribute('aria-hidden','true');
  el.innerHTML='<path fill="none" stroke="'+colors[i]+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="'+paths[i]+'"/>';return el;
 }
 states.forEach((state,i)=>{
  const span=document.createElement('span');span.append(icon(i),state);$('legend').append(span);
  $('state').add(new Option(state,i));
 });
 const widthKey=desktop?'desktopWidth':'width';
 function resize(value){
  const width=prefs[widthKey]=Math.max(25,Math.min(58,value));
  document.documentElement.style.setProperty('--width',width+'%');
  $('divider').setAttribute('aria-valuenow',Math.round(width));
 }
 resize(prefs[widthKey]??(desktop?40:35));
 $('divider').onpointerdown=e=>e.target.setPointerCapture(e.pointerId);
 $('divider').onpointermove=e=>{if(e.target.hasPointerCapture(e.pointerId))resize(100*e.clientX/innerWidth)};
 $('divider').onlostpointercapture=save;
 $('divider').onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){resize(prefs[widthKey]+(e.key==='ArrowLeft'?-2:2));save()}};
 function edit(n){
  if(!n||n.group)return;
  if(mode==='goal')return manage(n.id);
  $('form').dataset.key=n.id;$('rename').value=n.label;$('state').value=n.state;
  $('current').checked=progress===n.id;$('move').replaceChildren();
  for(const x of nodes.values())if(!parents(x).includes(n)&&(!n.tree||parents(x)[0].id===n.tree))$('move').add(new Option(x.id,x.id));
  $('move').value=n.parent;$('editor').showModal();
 }
 $('edit').onclick=()=>edit(nodes.get(focus));
 $('cancel').onclick=()=>$('editor').close();
 $('form').onsubmit=e=>{
  e.preventDefault();const id=$('form').dataset.key,n=nodes.get(id);
  if(!n||!$('rename').value.trim())return;
  const change=edits[id]??={};change.label=$('rename').value.trim();change.parent=$('move').value;
  if(Number($('state').value)!==n.state){change.state=Number($('state').value);change.stateAt=all[0].time}
  if($('current').checked!==(progress===id)){
   const saved=progressPrefs();
   saved.progress=$('current').checked?id:null;saved.progressAt=all[0].time;
  }
  save();$('editor').close();rebuild();selectNode(id);
 };
 $('assign').onchange=()=>{
  const m=byKey.get(selected);if(!m)return;
  const key=$('assign').dataset.key,target=$('assign').value||$('assign').dataset.original;
  if(!key)return;
  if(rules){
   if($('assign').value)rulePins[key]=target;else delete rulePins[key];
   save();rebuild();
   const next=byKey.get(m.key);
   if(next)choose(next,part,next.refs.find(r=>r.e.resultId===key)?.n.id||'all');
   return;
  }
  assign[key]=$('assign').value?target.slice(($('assign').dataset.prefix||'').length):'';
  save();rebuild();choose(byKey.get(selected),part,target);
 };
 function manage(id){
  const rows=goalRows(),src=$('goalSource');src.replaceChildren();
  for(const include of [true,false]){
   const group=document.createElement('optgroup');group.label=include?'目标树中':'仅在完整树';
   for(const r of rows)if(r.include===include)group.append(new Option(r.id,r.id));
   src.append(group);
  }
  if(rows.some(x=>x.id===id))src.value=id;
  $('sections').replaceChildren(...[...new Set(rows.map(r=>r.section))].map(label=>new Option(label,label)));
  src.onchange=()=>{
   const r=rows.find(x=>x.id===src.value);if(!r)return;
   $('includeGoal').checked=r.include;$('goalName').value=r.label;
   $('goalSection').value=r.section;$('goalOrder').value=r.order;$('goalText').value=r.summary||'';
   $('goalRule').textContent=overrides[r.id]?'已手动设置':r.include?'Codex 选入主线':'仅在完整树中留档';
  };
  src.onchange();$('goalDialog').showModal();
 }
 $('manageGoal').onclick=()=>manage(focus);
 $('goalCancel').onclick=()=>$('goalDialog').close();
 function finish(){save();$('goalDialog').close();switchMode(mode)}
 $('goalReset').onclick=()=>{delete overrides[$('goalSource').value];finish()};
 $('goalForm').onsubmit=e=>{
  e.preventDefault();const id=$('goalSource').value,r=goalRows().find(x=>x.id===id);
  if(!r)return;
  const x=overrides[id]??={};
  x.include=$('includeGoal').checked;x.section=$('goalSection').value.trim()||r.section;x.order=Number($('goalOrder').value);
  if($('goalName').value.trim()!==r.label)x.label=$('goalName').value.trim();
  if($('goalText').value.trim()!==r.summary)x.brief=$('goalText').value.trim();
  finish();
 };
 function expandList(open){$('results').hidden=!open;$('list').setAttribute('aria-expanded',String(open))}
 $('list').onclick=()=>expandList($('results').hidden);
 $('search').oninput=()=>{focus='all';origin=null;part=0;selected='';render();expandList(!!$('search').value)};
 function render(){
  mapUI.update(nodes,all,focus,progress,forest.filter);
  tree();
  const node=nodes.get(focus),query=$('search').value.toLowerCase().trim();
  const projection=mode==='goal'&&goalRows().find(x=>x.id===focus&&x.include);
  const matches=node?node.bundles||[]:all.filter(m=>focus==='waiting'?!m.review:!query||(m.q+m.a+m.thread.name+m.refs.map(r=>r.n.id+r.e.summary)).toLowerCase().includes(query)).map(m=>({m,part:0}));
  const ref=matches.find(x=>x.m.key===selected&&x.part===part)||matches.find(x=>x.m.key===selected)||matches[0];
  const title=projection?.label||node?.label||(query?'搜索结果':focus==='waiting'?'待归类':'全部对话');
  $('topic').textContent=title+' · '+matches.length+' 条关联记录';
  const list=$('results');list.replaceChildren();expandList(false);
  $('list').disabled=!ref;$('list').textContent=ref?'切换关联记录　⌄':'暂无记录';
  $('content').hidden=$('overview').hidden=!ref;
  if(!ref)return;
  for(const r of matches){
   const m=r.m;
   const b=button(list,r.e?.summary||m.review?.entries.at(-1)?.summary||m.q.slice(0,90),()=>choose(m,r.part,focus),ref===r);
   const small=document.createElement('small');small.textContent=date(m.time)+' · 第 '+(m.k+1)+' 条提问';b.prepend(small);
  }
  const m=ref.m,changed=selected!==m.key;selected=m.key;
  const note=m.notes[part-1];
  if(changed)$('context').open=false;
  const url='#'+selected+(note?'@'+part:'')+(node?'~'+encodeURIComponent(node.id):'');
  mapUI.address(url);
  $('crumb').textContent=projection?'目标树 › '+projection.displaySection.replaceAll(' > ',' › '):node?parents(node).map(x=>x.label).join(' › '):title;
  $('title').textContent=node?title:m.thread.name;
  const summary=projection?.summary||ref.e?.goalSummary||ref.e?.summary||m.review?.entries.at(-1)?.summary;
  $('brief').hidden=!summary;$('briefText').textContent=summary||'';
  $('briefLabel').textContent=projection&&overrides[focus]?.brief?'自定义摘要':projection?'目标树摘要':'Codex 摘要 · '+date(m.time);
  const panel=$('decision');panel.replaceChildren();panel.hidden=!node?.choices.length;
  for(const d of node?.choices||[]){
   const small=document.createElement('small'),quote=document.createElement('div');
   small.textContent='你的判断　'+date(d.m.time);quote.textContent=d.text;
   panel.append(small,quote);
   button(panel,'查看原话 ↗',()=>{choose(d.m);$('context').open=true;$('question').scrollIntoView({block:'center'})});
  }
  $('edit').hidden=!!rules||!node;
  const original=ref.e?.assignedFrom||ref.e?.path;
  const assignment=original?ref.e.resultId||m.digest+':'+original+':'+ref.e.part:'';
  $('assign').dataset.prefix=ref.e?.prefix||'';
  for(const opt of $('assign').options)opt.hidden=!!opt.value&&nodes.get(opt.value)?.tree!==node?.tree;
  $('assign').dataset.key=assignment;$('assign').dataset.original=original||'';
  $('assign').disabled=!assignment;$('assign').value=ref.e?.assignedFrom?ref.e.path:'';
  $('open').href='codex://threads/'+m.thread.id;
  $('meta').textContent=m.thread.name+' · '+date(m.time)+' · '+(m.k+1)+' / '+m.thread.rows.length;
  $('question').textContent=note?'所选文本\n'+note.quote+'\n\n你的评论\n'+note.comment:m.q;
  const parts=$('parts');parts.replaceChildren();
  let related=parts;
  const results=bundles(m.refs);
  if(results.length>7){
   const group=document.createElement('details'),head=document.createElement('summary');
   head.textContent='本轮 '+results.length+' 项成果';related=document.createElement('div');
   group.append(head,related);parts.append(group);
  }
  if(results.length>1||m.notes.length)for(const other of results){
   if(!other.part&&results.length===1)continue;
   let depth=1,label=other.n.label;
   const route=parents(other.n).map(n=>n.label);
   while(depth<route.length&&results.some(r=>r!==other&&parents(r.n).slice(-depth).map(n=>n.label).join(' › ')===label)){
    label=route.slice(-(++depth)).join(' › ');
   }
   button(related,label,()=>selectNode(other.n.id,other),other.n===node&&other.part===part).title=other.e.summary;
  }
  if(m.notes.length)button(parts,'整轮问答',()=>choose(m,0,focus),!note);
  for(const p of m.notes)if(!m.refs.some(r=>r.part===p.n))button(parts,(p.title||p.quote).slice(0,65),()=>choose(m,p.n),p===note);
  if(note?.source)button(parts,'↖ 回到引用原文',()=>{
   const key=m.thread.id+'.'+note.source.k;
   if(byKey.get(key)?.excluded)filterTree('');
   choose(byKey.get(key),0,null,{m,p:note});
  });
  if(origin)button(parts,'↩ 返回注释 '+origin.p.n,()=>choose(origin.m,origin.p.n),true);
  if(!note)for(const link of m.links)if(!link.m.excluded)button(parts,'↳ '+(link.p.title||link.p.quote).slice(0,55),()=>choose(link.m,link.p.n));
  $('evidence').textContent=m.review?(m.review.source==='manual'?'手动归类':m.review.source==='codex-inline'?'Codex 原生记录':'Codex 审阅补录')+' · '+date(m.time):'尚未归类';
  for(const [id,step] of [['prev',-1],['next',1]]){
   let k=m.k+step,next=byKey.get(m.thread.id+'.'+k);
   while(next?.excluded){k+=step;next=byKey.get(m.thread.id+'.'+k)}
   $(id).disabled=!next;$(id).onclick=()=>choose(next);
  }
  const raw=(note?.answer||m.review?.body||m.a).replace(marker,'').replace(/visualize.*?/g,'');
  const attached=m.report&&data.reports?.[m.report]?.match(/(?:^\|[^\n]+\|[ \t]*(?:\n|$)){3,}/m)?.[0];
  const block=attached||[ref.e?.summary].filter(s=>s&&s!==summary).join('');
  $('outcome').hidden=!block;markdown($('outcome'),block||'');
  const tableRef=ref.e?.table;
  const sourceTable=tableRef&&m.a.replace(/\r/g,'').match(/(?:^\|[^\n]+\|[ \t]*(?:\n|$)){3,}/gm)?.find(t=>t.split('\n')[0].trim()===tableRef.header);
  if(sourceTable){
   $('outcome').hidden=false;
   markdown($('outcome'),'### '+tableRef.heading+'\n\n'+sourceTable);
  }else if(ref.rows?.length>1){
   const target=$('outcome'),wrap=document.createElement('div'),table=document.createElement('table');
   wrap.className='table-wrap';wrap.append(table);
   if(!attached)target.replaceChildren();
   target.prepend(wrap);target.hidden=false;
   const header=table.createTHead().insertRow();
   for(const name of ['对照项','结果与限制']){
    const th=document.createElement('th');th.textContent=name;header.append(th);
   }
   const body=table.createTBody();
   for(const [i,e] of ref.rows.entries()){
    const row=body.insertRow(),labels=(e.sourcePath||e.path).split(' > ');
    let size=1;
    while(size<labels.length&&ref.rows.some(x=>x!==e&&x.sourcePath!==e.sourcePath&&x.sourcePath?.endsWith(labels.slice(-size).join(' > '))))size++;
    row.insertCell().textContent=e.sourcePath&&e.sourcePath!==e.path?labels.slice(-size).join(' › '):String(i+1);
    row.insertCell().textContent=e.summary;
   }
  }
  $('answerLabel').textContent=raw?'原始回复':'本条没有独立回复';
  const el=$('answer');
  if(markdown(el,raw,origin?.p.quote)===false&&origin){
   const src=origin.p.source,mark=document.createElement('mark');mark.textContent=m.a.slice(src.start,src.end);
   el.replaceChildren(m.a.slice(0,src.start),mark,m.a.slice(src.end));
  }
 }
 const mapUI=view==='outline'?{
  update(){},read(){},address(hash){history.replaceState(null,'',hash)}
 }:createMap($,prefs,save,selectNode,()=>filterTree(''),view);
 const stream=new EventSource('/events'+suffix);
 stream.onerror=()=>{$('status').textContent='连接中断，正在重连'};
 stream.addEventListener('unavailable',()=>{$('status').textContent='本地索引暂不可用，正在重试'});
 stream.onmessage=event=>{
  try{
   data=JSON.parse(event.data);rebuild();
   if(origin){const m=byKey.get(origin.m.key);origin=m?.notes[origin.p.n-1]?{m,p:m.notes[origin.p.n-1]}:null}
   if(first){
    first=false;
    const raw=location.hash.slice(1),split=raw.indexOf('~');
    const [key,p]=(split<0?raw:raw.slice(0,split)).split('@');
    const id=split<0?null:decodeURIComponent(raw.slice(split+1));
    if(byKey.has(key)&&!byKey.get(key).excluded){
     mapUI.read();
     const n=nodes.get(id)||byKey.get(key).refs.find(r=>r.e.sourcePath===id)?.n||byKey.get(key).refs.at(-1)?.n;
     for(const x of parents(n))closed.delete(x.id);
     return choose(byKey.get(key),Number(p)||0,n?.id);
    }
    if(mode==='goal')return switchMode(mode);
    if(progress)return locate();
   }
   render();
  }catch(e){console.error(e);$('status').textContent='地图加载失败，请查看服务日志'}
 };
}
if(typeof module!=='undefined')module.exports={projectTree,splitNotes,bundles,goalPath,forestView,ruleView};
else start();
