'use strict';
// Keep containment separate from evidence. A turn may contain several results.
function graphIndex(nodes,all,manual){
 const children=new Map(),edges=new Map(),sizes=new Map();
 for(const n of nodes.values()){
  if(!children.has(n.parent))children.set(n.parent,[]);
  children.get(n.parent).push(n);
 }
 function size(id){
  if(!sizes.has(id))sizes.set(id,Number(!nodes.get(id).group)+(children.get(id)||[]).reduce((s,n)=>s+size(n.id),0));
  return sizes.get(id);
 }
 for(const id of nodes.keys())size(id);
 function connect(a,b,type,custom=false){
  if(a===b||!nodes.has(a)||!nodes.has(b))return;
  if(type==='同轮'&&a>b)[a,b]=[b,a];
  const e={a,b,type,custom};
  edges.set(JSON.stringify(e),e);
 }
 for(const m of all){
  const ids=[...new Set(m.refs.map(r=>r.n.id))];
  ids.forEach((a,i)=>{
   for(const b of ids.slice(i+1))connect(a,b,'同轮');
   for(const {m:reply,p} of m.links)for(const r of reply.refs)
    if(r.part===p.n)connect(r.n.id,a,'引用所在轮');
  });
 }
 for(const {a,b,type} of manual)connect(a,b,type,true);
 return {children,sizes,edges:[...edges.values()]};
}
if(typeof module!=='undefined')module.exports={graphIndex};

function createMap($,prefs,save,select,clearFilter,view){
 let hoverTimer,viewKey="";
 const canvas=$('canvas'),world=$('world'),trail=$('trail'),dialog=$('relations');
 const manual=prefs.relations??=[];
 let nodes=new Map(),all=[],index,branch=null,focus,progress,filter,hash='',subject;
 let x=0,y=0,z=1,width=0,height=0,lastWidth=0,drag,show=true,dirty=true;
 const kids=id=>index.children.get(id)||[];
 const path=id=>{
  const result=[];
  for(let n=nodes.get(id);n;n=nodes.get(n.parent))result.unshift(n);
  return result;
 };
 const label=id=>path(id).map(n=>n.label).join(' › ');
 function el(parent,tag,cls,text){
  const node=document.createElement(tag);node.className=cls;
  if(text!=null)node.textContent=text;
  parent.append(node);return node;
 }
 function btn(parent,text,action,cls=''){
  const b=el(parent,'button',cls,text);b.onclick=action;return b;
 }
 function address(value){
  hash=value;
  const next=document.body.dataset.page==='read'?hash:'';
  if(location.hash!==next)history.replaceState(null,'',location.pathname+location.search+next);
 }
 function page(name){
  if(name!=='map'){document.body.classList.remove('immersive');clearTimeout(hoverTimer)}
  document.body.dataset.page=name;
  for(const [id,key] of [['atlasHome','map'],['catalog','list'],['reader','read']])
   $(id).setAttribute('aria-pressed',String(name===key));
  address(hash);
  if(name==='map'&&index)draw();
 }
 const read=()=>page('read');
 $('expandMap').onclick=()=>{document.body.classList.toggle('immersive');dirty=true};
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!dialog.open)document.body.classList.remove('immersive');
 });
 function open(id){
  read();select(id);
 }
 $('atlasHome').onclick=$('backMap').onclick=()=>page('map');
 $('catalog').onclick=()=>page('list');
 $('reader').onclick=read;
 $('search').addEventListener('input',read,true);
 $('tree').addEventListener('click',e=>{if(e.target.closest('button'))read()},true);
 $('locate').addEventListener('click',read,true);
 $('readerLinks').onclick=()=>relations(focus);
 $('dismiss').onclick=()=>dialog.close();
 function enter(id){
  branch=id;dirty=true;viewKey="";page('map');
 }
 function visibleEdges(){
  return $('linksToggle').value==='manual'?index.edges.filter(e=>e.custom):index.edges;
 }
 function relations(id,other=null){
  subject=id;
  $('subject').textContent=label(id)+(other?' ↔ '+label(other):'');
  $('linkForm').hidden=!!other;
  const box=$('neighbors');box.replaceChildren();
  const inside=new Set([id]);
  for(const key of inside)for(const n of kids(key))inside.add(n.id);
  const relevant=visibleEdges().filter(e=>{
   if(!other)return inside.has(e.a)||inside.has(e.b);
   const across=inside.has(e.a)?e.b:inside.has(e.b)?e.a:null;
   return path(across).some(n=>n.id===other);
  });
  const internal=e=>inside.has(e.a)&&inside.has(e.b);
  relevant.sort((a,b)=>Number(internal(a))-Number(internal(b))||Number(b.custom)-Number(a.custom));
  $('relationHelp').textContent=($('linksToggle').value==='manual'?'仅手动 · ':'')+relevant.filter(e=>!internal(e)).length+' 条外部关联 · '+relevant.filter(internal).length+' 条内部关联';
  for(const e of relevant){
   const outgoing=inside.has(e.a);
   if(!outgoing&&!inside.has(e.b))continue;
   const from=outgoing?e.a:e.b,to=outgoing?e.b:e.a;
   const row=el(box,'div','relation');
   const direction=['同轮','关联'].includes(e.type)?' ↔ '+e.type:outgoing?' → '+e.type:' ← 被对方'+(e.type==='引用所在轮'?'引用所在轮':e.type);
   el(row,'small','', (internal(e)?'内部 · ':'')+(from===id?'本节点':label(from))+direction+(e.custom?' · 手动':''));
   btn(row,label(to),()=>{
    dialog.close();
    if(nodes.get(to).group)enter(to);
    else{branch=nodes.get(to).parent;dirty=true;open(to)}
   });
   if(e.custom)btn(row,'移除',()=>{
    const i=manual.findIndex(r=>r.a===e.a&&r.b===e.b&&r.type===e.type);
    if(i>=0)manual.splice(i,1);
    refreshLinks();
   });
  }
  if(!box.childElementCount)el(box,'p','','暂无关联。可在下方连接其他节点。');
  const target=$('targetNode');
  target.replaceChildren(new Option('选择目标路径',''));
  for(const n of nodes.values())if(n.id!==id)target.add(new Option(label(n.id),n.id));
  if(!dialog.open)dialog.showModal();
 }
 function refreshLinks(){
  save();index=graphIndex(nodes,all,manual);relations(subject);
  if(document.body.dataset.page==='map')draw();
 }
 $('linkForm').onsubmit=e=>{
  e.preventDefault();
  const b=$('targetNode').value,type=$('kind').value;
  if(!manual.some(r=>r.a===subject&&r.b===b&&r.type===type))manual.push({a:subject,b,type});
  refreshLinks();
 };
 function transform(){world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'}
 function zoom(f,u=canvas.clientWidth/2,v=canvas.clientHeight/2){
  const next=Math.max(Math.min(.25,z),Math.min(5,z*f));
  x=u-(u-x)*next/z;y=v-(v-y)*next/z;z=next;transform();
 }
 $('fit').onclick=()=>fit();$('plus').onclick=()=>zoom(1.2);$('minus').onclick=()=>zoom(1/1.2);
 canvas.onwheel=e=>{
  e.preventDefault();
  const rect=canvas.getBoundingClientRect();
  zoom(Math.exp(-e.deltaY*.001),e.clientX-rect.left,e.clientY-rect.top);
 };
 let panMoved=false;
 canvas.onpointerdown=e=>{
  panMoved=false;
  if(e.target.closest('button,.hit'))return;
  canvas.setPointerCapture(e.pointerId);drag=[e.clientX-x,e.clientY-y];
 };
 canvas.onpointermove=e=>{
  if(!drag)return;
  panMoved=true;x=e.clientX-drag[0];y=e.clientY-drag[1];transform();
 };
 canvas.onlostpointercapture=()=>drag=null;
 function svg(parent,tag,attrs){
  const s=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))s.setAttribute(key,value);
  parent.append(s);return s;
 }

 // Only the selected renderer attaches event handlers to the canvas.
 function treeRenderer(){
  function fit(){
   if(!bounds)return;
   const {left,top,w,h}=bounds;
   z=Math.min(1.15,canvas.clientWidth/w,canvas.clientHeight/h);
   x=(canvas.clientWidth-w*z)/2-left*z;y=(canvas.clientHeight-h*z)/2-top*z;transform();
  }
  let expanded=[],full=false,side=false,lastHeight=0,rootPoint,bounds;
  const tip=$('nodeTip');
  function reset(){
   full=false;expanded=branch?[branch]:[];dirty=true;
  }
  function reveal(id){
   if(full||!kids(id).length)return;
   const chain=path(id).map(n=>n.id);
   const next=branch?chain.slice(chain.indexOf(branch)):chain;
   if(JSON.stringify(next)===JSON.stringify(expanded))return;
   expanded=next;draw(id);
  }
  function collapse(){
   if(full||expanded.length>(branch?1:0)){reset();draw()}
  }
  canvas.addEventListener('click',e=>{
   if(!e.target.closest('button')&&!panMoved)collapse();
  });
  $('allLevels').onclick=()=>{
   if(full)reset();
   else{full=true;dirty=true}
   draw();
  };
  $('direction').onclick=()=>{side=!side;dirty=true;draw()};
  function camera(cw,ch){
   const scale=Math.min(cw/width,ch/height);
   z=Math.max(.90,Math.min(1.08,scale));
   x=width*z<=cw?(cw-width*z)/2:side?10:cw/2-rootPoint.u*z;
   y=height*z<=ch?Math.min((ch-height*z)/2,Math.max(12,ch*.09)):side?ch/2-rootPoint.v*z:10;
   transform();
  }
  // In full mode compact sibling subtrees against their per-level contours.
  // In hover mode there is only one open parent at each level, so lay out
  // its children independently to keep all existing rows stationary.
  function arrange(root,points,cw,ch){
   const gap=side?66:Math.min(122,Math.max(82,(cw-10)/4));
   const step=side?152:112;
   const available=side?ch:cw;
   const margin=side?35:gap/2+3;
   function pack(p){
    const left=[],right=[];
    for(const child of p.children){
     const sub=pack(child);
     let offset=0;
     for(let i=0;i<Math.min(right.length,sub.left.length);i++)
      offset=Math.max(offset,right[i]+gap-sub.left[i]);
     child.offset=offset;
     for(let i=0;i<sub.left.length;i++){
      left[i]??=offset+sub.left[i];right[i]=offset+sub.right[i];
     }
    }
    const mid=(p.children.at(-1)?.offset||0)/2;
    for(const child of p.children)child.offset-=mid;
    return {left:[0,...left.map(v=>v-mid)],right:[0,...right.map(v=>v-mid)]};
   }
   if(full)pack(root);
   const first=36;
   root.level=0;root.pos=full?0:available/2;
   for(const p of points){
    const minimum=p.children.length<=6?52:70;
    const stride=full||side?gap:Math.max(minimum,Math.min(gap,(cw-8)/p.children.length));
    const spread=stride*(p.children.length-1);
    const start=spread+2*margin>available?(available-spread)/2:
     Math.min(available-margin-spread,Math.max(margin,p.pos-spread/2));
    p.children.forEach((child,i)=>{
     child.level=p.level+1;child.pos=full?p.pos+child.offset:start+i*stride;child.stride=stride;
    });
   }
   const lo=Math.min(...points.map(p=>p.pos)),hi=Math.max(...points.map(p=>p.pos));
   const span=full?hi-lo+2*margin:available;
   const depth=Math.max(...points.map(p=>p.level));
   for(const p of points){
    const pos=full?p.pos-lo+margin:p.pos;
    p.u=side?79+step*p.level:pos;
    p.v=side?pos:first+p.level*step;
    p.labelWidth=side?138:(p===root?Math.min(230,cw-24):p.stride-3);
   }
   width=side?158+step*depth:span;
   height=side?span:first+depth*step+64;
   const left=Math.min(...points.map(p=>p.u-p.labelWidth/2))-4;
   const right=Math.max(...points.map(p=>p.u+p.labelWidth/2))+4;
   const top=Math.min(...points.map(p=>p.v))-24;
   bounds={left,top,w:right-left,h:Math.max(...points.map(p=>p.v))+56-top};
   rootPoint=root;
  }
  function draw(revealed=null){
   const cw=canvas.clientWidth;
   if(!index||!cw||!canvas.clientHeight)return;
   clearTimeout(hoverTimer);tip.hidden=true;
   if(!nodes.has(branch)||!kids(branch).length)branch=null;
   trail.replaceChildren();world.replaceChildren();
   if(branch||filter)btn(trail,filter?'全部子项目':'项目总览',()=>filter?clearFilter():enter(null));
   if(filter)btn(trail,filter,()=>enter(null));
   for(const n of path(branch))btn(trail,'› '+n.label,()=>enter(n.id));
   if(branch)btn(trail,'↑ 上一级',()=>enter(nodes.get(branch).parent),'up');
   trail.scrollLeft=trail.scrollWidth;
   const ch=canvas.clientHeight;
   const roots=branch?[nodes.get(branch)]:kids(null);
   $('allLevels').disabled=$('direction').disabled=!roots.length;
   if(!roots.length){
    world.style.transform='';
    btn(world,all.length?'暂无树节点 · 阅读全部对话':'暂无记录',()=>{read();$('search').value='';$('search').oninput()},'empty');
    dirty=true;return;
   }
   const key=JSON.stringify([branch,filter]);
   if(viewKey!==key){reset();viewKey=key}
   $('allLevels').textContent=full?'收起全部':'全部展开';
   $('direction').textContent=side?'↓ 纵向':'→ 横向';
   $('allLevels').setAttribute('aria-pressed',String(full));
   const points=[],wires=[];
   function add(n,parent){
    const p={n,parent,children:[]};
    points.push(p);
    if(parent){parent.children.push(p);wires.push({a:parent,b:p})}
    return p;
   }
   const root=branch?add(nodes.get(branch),null):add(null,null);
   if(!branch)for(const n of roots)add(n,root);
   for(const p of points){
    if(p.n&&(full||expanded.includes(p.n.id)))for(const n of kids(p.n.id))add(n,p);
   }
   arrange(root,points,cw,ch);
   const layer=svg(world,'svg',{width,height,class:'wires'});
   const active=new Set(path(progress).map(n=>n.id));
   function highlight(p){
    tip.hidden=true;
    if(p&&(p.caption.scrollHeight>p.caption.clientHeight+1||p.caption.scrollWidth>p.caption.clientWidth)){
     tip.textContent=p.n?.label||p.caption.textContent;tip.hidden=false;
     const u=x+p.u*z,v=y+p.v*z;
     tip.style.left=Math.max(5,Math.min(cw-tip.offsetWidth-5,u-tip.offsetWidth/2))+'px';
     tip.style.top=(v<tip.offsetHeight+20?v+45:v-tip.offsetHeight-15)+'px';
    }
    const chain=new Set();
    for(let q=p;q;q=q.parent)chain.add(q);
    for(const {a,b,line} of wires)line.classList.toggle('lit',chain.has(b)||a===p);
   }
   for(const p of points){
    const {n}=p;
    const depth=n?path(n.id).length:0;
    const group=n&&kids(n.id).length>0;
    const b=btn(world,'',e=>{
     if(!n)return collapse();
     if(n.target&&n.group&&!group){$('inboxButton').click();return}
     if(e.shiftKey||n.group&&(!group||n.id===branch))relations(n.id);
     else if(group&&n.id!==branch)enter(n.id);
     else open(n.id);
    },n?'node':'projectRoot');
    const title=n?n.label:$('projectPicker').selectedOptions[0]?.text.replace(/\s*·\s*\d+$/,'')||'项目';
    b.classList.toggle('hub',depth<2);
    b.classList.toggle('green',!!n&&progress===n.id);
    b.classList.toggle('onPath',!!n&&active.has(n.id));
    b.classList.toggle('expanded',!!group&&p.children.length>0);
    b.classList.toggle('fresh',!!revealed&&p.parent?.n?.id===revealed);
    b.dataset.id=n?.id||'';b.dataset.depth=depth;
    b.setAttribute('aria-label',n?label(n.id):title);
    if(group)b.setAttribute('aria-expanded',String(!!p.children.length));
    b.style.setProperty('--dot',5+17*Math.pow(.68,depth)+'px');
    b.style.transform='translate('+p.u+'px,'+p.v+'px) translate(-50%,-50%)';
    const prefix=p.parent?.n?.label;
    const short=prefix&&title.startsWith(prefix+' · ')?title.slice(prefix.length+3):title;
    p.caption=el(b,'span','caption',short);
    if(n?.target&&n.group&&!group)b.title='暂无记录，点击管理归类';
    p.caption.style.maxWidth=p.labelWidth+'px';p.caption.style.width='max-content';
    if(p.labelWidth<98)p.caption.style.fontSize='12px';
    b.onmouseenter=()=>{
     if(drag)return;
     clearTimeout(hoverTimer);highlight(p);
     if(group&&!full&&!expanded.includes(n.id))hoverTimer=setTimeout(()=>{
      if(!drag&&!dialog.open&&b.isConnected&&canvas.clientWidth)reveal(n.id);
     },210);
    };
    b.onfocus=()=>highlight(p);
    b.onmouseleave=b.onblur=()=>{clearTimeout(hoverTimer);highlight(null)};
    if(n)b.oncontextmenu=e=>{e.preventDefault();relations(n.id)};
    b.onpointerdown=()=>clearTimeout(hoverTimer);
   }
   for(const link of wires){
    const {a,b}=link;
    const bottom=a.v+15+a.caption.offsetHeight;
    const d=side
     ? 'M'+(a.u+8)+' '+a.v+' C'+(a.u+93)+' '+a.v+' '+(b.u-93)+' '+b.v+' '+(b.u-5)+' '+b.v
     : 'M'+a.u+' '+bottom+' C'+a.u+' '+(a.v+77)+' '+b.u+' '+(b.v-42)+' '+b.u+' '+(b.v-5);
    link.line=svg(layer,'path',{d,class:active.has(b.n.id)?'hierarchy onPath':'hierarchy'});
   }
   if(dirty||cw!==lastWidth||ch!==lastHeight)camera(cw,ch);
   else if(revealed){
    const row=points.filter(p=>p.parent?.n?.id===revealed);
    if(row.length){
     if(side)x-=Math.max(0,x+row[0].u*z+78*z-cw);
     else y-=Math.max(0,y+row[0].v*z+53*z-ch);
    }
    transform();
   }else transform();
   lastWidth=cw;lastHeight=ch;dirty=false;
  }
  new ResizeObserver(()=>{if(canvas.clientWidth&&(canvas.clientWidth!==lastWidth||canvas.clientHeight!==lastHeight))draw()}).observe(canvas);


  return {draw,fit};
 }
 function graphRenderer(){
  function fit(){
   z=Math.min(1.15,canvas.clientWidth/width,canvas.clientHeight/height);
   x=(canvas.clientWidth-width*z)/2;y=(canvas.clientHeight-height*z)/2;transform();
  }
  $('linksToggle').onchange=()=>{
   show=$('linksToggle').value!=='none';draw();
  };
  // Start siblings in adjacent sectors. Springs preserve branches, while repulsion
  // leaves room for individual results. Never invent links between unrelated roots.
  function layout(points,springs,w,h){
   const ratio=Math.max(.45,Math.min(2.2,w/h));
   const scale=42*Math.sqrt(points.length);
   for(const p of points){
    const angle=2*Math.PI*(p.i+.5)/points.length+.38;
    const r=scale*.17;
    p.x=Math.cos(angle)*r*Math.sqrt(ratio)+Math.sin(p.i*13)*4;
    p.y=Math.sin(angle)*r/Math.sqrt(ratio)+Math.cos(p.i*7)*4;
    p.vx=p.vy=0;
   }

   for(let step=0;step<145;step++){
    for(const p of points){
     p.vx-=p.x*.012/ratio;
     p.vy-=p.y*.012*ratio;
     for(let j=0;j<p.i;j++){
      const q=points[j],dx=p.x-q.x,dy=p.y-q.y;
      const d2=dx*dx+dy*dy+.01;
      const f=(d2<625?255:90)/(d2*(1+d2/18000));
      p.vx+=dx*f;p.vy+=dy*f;q.vx-=dx*f;q.vy-=dy*f;
     }
    }
    for(const {a,b} of springs){
     const dx=a.x-b.x,dy=a.y-b.y,d=Math.sqrt(dx*dx+dy*dy)||1;
     const f=(1-82/d)*.018;
     a.vx-=dx*f;a.vy-=dy*f;b.vx+=dx*f;b.vy+=dy*f;
    }
    for(const p of points){
     const speed=Math.max(1,Math.abs(p.vx)/10,Math.abs(p.vy)/10);
     p.x+=p.vx/speed;p.y+=p.vy/speed;p.vx*=.58;p.vy*=.58;
    }
   }
   for(const [axis,span] of [['x',w],['y',h]]){
    const values=points.map(p=>p[axis]),lo=Math.min(...values),hi=Math.max(...values);
    const factor=Math.min((span-50)/(hi-lo||1),1.6+Math.min(w,h)/scale);
    for(const p of points)p[axis]=span/2+(p[axis]-(hi+lo)/2)*factor;
   }
  }
  let frame=0,hover=null,moving=null,suppress=false;
  const tip=$('nodeTip'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  // Keep the pointer's target fixed while opening the next level.
  let expanded=[],positions=new Map();
  function reveal(id){
   const chain=path(id).filter(n=>kids(n.id).length).map(n=>n.id);
   const next=branch?chain.slice(chain.indexOf(branch)):chain;
   if(JSON.stringify(expanded)===JSON.stringify(next))return;
   expanded=next;draw(id);
  }
  function collapse(){
   if(expanded.length>(branch?1:0)){expanded=branch?[branch]:[];draw()}
  }
  canvas.addEventListener('click',e=>{
   if(!e.target.closest('button,.hit')&&!panMoved)collapse();
  });
  function place(points,roots,candidates,w,h){
   const top=branch||filter?64:35;
   const pad=Math.min(w*.22,76);
   if(roots.some(p=>!positions.has(p.n.id))){
    const edges=candidates.filter(e=>!e.a.parent&&!e.b.parent);
    layout(roots,edges,Math.max(55,w-2*pad+50),Math.max(55,h-top-58+50));
    for(const p of roots){p.x+=pad-25;p.y+=top-25}
   }
   const placed=[];
   for(const p of points){
    const old=positions.get(p.n.id);
    if(old){p.x=old.x;p.y=old.y}
    else if(p.parent){
     const parent=p.parent;
     let best=Infinity;
     // Search around the parent for space for both the dot and its caption.
     const left=-x/z,right=(w-x)/z;
     const minY=(top-y)/z,maxY=(h-52-y)/z;
     for(let k=0;k<520;k++){
      const angle=2.399963*k+p.i*1.72;
      const radius=67+Math.sqrt(k/520)*Math.min(440,Math.hypot(w,h));
      const u=parent.x+Math.cos(angle)*radius,v=parent.y+Math.sin(angle)*radius;
      const outside=Math.max(0,left+48-u,u-right+48,minY-v,v-maxY);
      let cost=radius+outside*18;
      if(cost>=best)continue;
      for(const q of placed){
       const dx=Math.abs(u-q.x),dy=Math.abs(v-q.y);
       const d=Math.hypot(dx,dy);
       cost+=Math.max(0,66-d)*7+Math.max(0,1-Math.max(dx/108,dy/57))*1500;
       // Avoid running a new spoke through a previously placed node.
       if(q!==parent){
        const t=((q.x-parent.x)*(u-parent.x)+(q.y-parent.y)*(v-parent.y))/(radius*radius);
        if(t>0&&t<1)cost+=Math.max(0,28-Math.hypot(q.x-parent.x-t*(u-parent.x),q.y-parent.y-t*(v-parent.y)))*9;
       }
      }
      if(cost<best){best=cost;p.x=u;p.y=v}
     }
    }
    placed.push(p);
   }
   positions=new Map(points.map(p=>[p.n.id,p]));
  }


  function draw(revealed=null){
   const cw=canvas.clientWidth,ch=canvas.clientHeight;
   if(!index||!cw||!ch)return;
   clearTimeout(hoverTimer);cancelAnimationFrame(frame);hover=moving=null;tip.hidden=true;
   if(!nodes.has(branch)||!kids(branch).length)branch=null;
   trail.replaceChildren();world.replaceChildren();
   if(branch||filter)btn(trail,filter?'全部子项目':'项目总览',()=>filter?clearFilter():enter(null));
   if(filter)btn(trail,filter,()=>enter(null));
   for(const n of path(branch))btn(trail,'› '+n.label,()=>enter(n.id));
   if(branch)btn(trail,'↑ 上一级',()=>enter(nodes.get(branch).parent),'up');
   trail.scrollLeft=trail.scrollWidth;
   const roots=branch?[nodes.get(branch)]:kids(null);
   if(!roots.length){
    world.style.transform='';
    btn(world,all.length?'暂无树节点 · 阅读全部对话':'暂无记录',()=>{read();$('search').value='';$('search').oninput()},'empty');
    dirty=true;return;
   }
   const key=JSON.stringify([branch,filter]);
   if(viewKey!==key||dirty||width!==cw||height!==ch){
    positions.clear();
    if(viewKey!==key)expanded=branch?[branch]:[];
    viewKey=key;dirty=true;x=0;y=0;z=1;
   }
   width=cw;height=ch;
   const points=[],lookup=new Map(),tree=[],pairs=new Map();
   function add(n,parent){
    const p={n,parent,i:points.length,children:[],near:new Set(),degree:0};
    points.push(p);lookup.set(n.id,p);
    if(parent){parent.children.push(p);tree.push({a:parent,b:p})}
   }
   for(const n of roots)add(n,null);
   for(const id of expanded){
    const parent=lookup.get(id);
    if(parent)for(const child of kids(id))add(child,parent);
   }
   const owner=id=>{while(id&&!lookup.has(id))id=nodes.get(id)?.parent;return lookup.get(id)};
   if(show)for(const edge of visibleEdges()){
    const a=owner(edge.a),b=owner(edge.b);
    if(!a||!b||a===b)continue;
    const key=Math.min(a.i,b.i)+'/'+Math.max(a.i,b.i);
    const rank=edge.custom?3:edge.type==='同轮'?1:2;
    if((pairs.get(key)?.rank||0)<rank)pairs.set(key,{a,b,edge,rank});
   }
   const candidates=[...pairs.values()].sort((a,b)=>b.rank-a.rank);
   // Keep dense co-occurrence sets from overriding the tree's geometry.
   function sparse(list){
    for(const p of points)p.degree=0;
    return list.filter(({a,b,rank})=>{
     if(rank<3&&(a.degree>=2||b.degree>=2))return false;
     a.degree++;b.degree++;return true;
    });
   }
   place(points,points.slice(0,roots.length),sparse(candidates),cw,ch);
   const distance=({a,b})=>Math.hypot(a.x-b.x,a.y-b.y);
   const extra=sparse(candidates.sort((a,b)=>b.rank-a.rank||distance(a)-distance(b)));
   const layer=svg(world,'svg',{width,height,class:'wires'});
   const wires=tree.concat(extra);
   for(const link of wires){
    const {a,b,edge}=link;
    a.near.add(b);b.near.add(a);
    link.line=svg(layer,'line',{class:edge?'cross':'hierarchy'});
    if(edge){
     const hit=link.hit=svg(layer,'line',{class:'hit'});
     hit.onclick=()=>relations(a.n.id,b.n.id);
     hit.onmouseenter=()=>link.line.classList.add('lit');
     hit.onmouseleave=()=>link.line.classList.remove('lit');
     svg(hit,'title',{}).textContent=a.n.label+' · '+edge.type+' · '+b.n.label;
    }
   }
   const green=new Set([progress,...manual.flatMap(e=>[e.a,e.b])]);
   function highlight(p){
    hover=p;tip.hidden=!p||(!p.caption.dataset.short&&p.caption.scrollWidth<=p.caption.clientWidth&&p.caption.scrollHeight<=p.caption.clientHeight+1);
    if(!tip.hidden){
     tip.textContent=p.n.label+'  ·  '+(kids(p.n.id).length?index.sizes.get(p.n.id)+' 个成果':p.n.refs.length+' 条记录');
     const u=x+p.u*z,v=y+p.v*z;
     tip.style.left=Math.max(6,Math.min(cw-tip.offsetWidth-6,u-tip.offsetWidth/2))+'px';
     tip.style.top=(v<tip.offsetHeight+24?v+15:v-tip.offsetHeight-15)+'px';
    }
    for(const q of points)q.button.classList.toggle('dim',!!p&&q!==p&&!p.near.has(q)&&!expanded.includes(q.n.id));
    for(const {a,b,line} of wires){
     line.classList.toggle('dim',!!p&&p!==a&&p!==b);
     line.classList.toggle('lit',p===a||p===b);
    }
   }
   for(const p of points){
    const {n}=p,group=kids(n.id).length>0;
    const depth=path(n.id).length-1,major=depth===0;
    const diameter=5+14*Math.pow(.62,depth);
    const button=p.button=btn(world,'',e=>{
     if(suppress&&e.detail)return;
     if(n.target&&n.group&&!group){$('inboxButton').click();return}
     if(e.shiftKey||n.group&&(!group||n.id===branch))relations(n.id);
     else if(group&&n.id!==branch)enter(n.id);
     else open(n.id);
    },'node'+(major?' hub':'')+(green.has(n.id)?' green':''));
    button.dataset.id=n.id;
    button.setAttribute('aria-label',label(n.id));
    button.style.setProperty('--dot',diameter+'px');
    button.style.width=button.style.height=Math.max(22,diameter+6)+'px';
    button.dataset.depth=depth;
    const prefix=p.parent?.n.label;
    const short=prefix&&n.label.startsWith(prefix+' · ')?n.label.slice(prefix.length+3):n.label;
    p.caption=el(button,'span','caption',short);
    if(short!==n.label)p.caption.dataset.short='1';
    p.caption.style.width=(major?128:92)+'px';
    if(p.parent?.children.length>10)p.caption.classList.add('compact');
    if(expanded.includes(n.id))button.classList.add('expanded');
    if(p.parent&&p.parent.n.id===revealed)button.classList.add('fresh');
    button.onmouseenter=()=>{
     if(moving||drag)return;
     clearTimeout(hoverTimer);highlight(p);
     hoverTimer=setTimeout(()=>{
      if(!moving&&!drag&&!dialog.open&&hover===p&&button.isConnected&&canvas.clientWidth)reveal(n.id);
     },180);
    };
    button.onfocus=()=>highlight(p);
    button.onmouseleave=button.onblur=()=>{
     if(hover===p){clearTimeout(hoverTimer);highlight(null)}
    };
    button.oncontextmenu=e=>{e.preventDefault();relations(n.id)};
    button.onpointerdown=e=>{
     if(e.button!==0)return;
     clearTimeout(hoverTimer);suppress=false;
     moving={p,x:e.clientX,y:e.clientY,u:p.u,v:p.v};
     button.setPointerCapture(e.pointerId);
    };
    button.onpointermove=e=>{
     if(moving?.p!==p)return;
     const dx=e.clientX-moving.x,dy=e.clientY-moving.y;
     if(!suppress&&Math.hypot(dx,dy)<4)return;
     if(!suppress)highlight(null);
     suppress=true;
     p.x=moving.u+dx/z;p.y=moving.v+dy/z;paint();
    };
    button.onlostpointercapture=()=>{moving=null};
   }
   function paint(){
    for(const p of points){
     const dx=moving?.p===p?0:p.dx||0,dy=moving?.p===p?0:p.dy||0;
     p.u=p.x+dx;p.v=p.y+dy;
     p.button.style.transform='translate('+p.u+'px,'+p.v+'px) translate(-50%,-50%)';
    }
    for(const {a,b,line,hit} of wires){
     for(const s of hit?[line,hit]:[line]){
      s.setAttribute('x1',a.u);s.setAttribute('y1',a.v);
      s.setAttribute('x2',b.u);s.setAttribute('y2',b.v);
     }
    }
   }
   let last=0;
   function animate(t){
    if(!canvas.clientWidth||!layer.isConnected||expanded.length||reduced.matches)return;
    if(!moving&&!drag&&!hover&&!expanded.length&&!dialog.open&&!reduced.matches&&t-last>48){
     last=t;
     for(const p of points){
      p.dx=2.6*Math.sin(.00055*t+p.i*2.4);
      p.dy=2.6*Math.cos(.00048*t+p.i*1.8);
     }
     paint();
    }
    frame=requestAnimationFrame(animate);
   }
   paint();frame=requestAnimationFrame(animate);
   if(dirty||cw!==lastWidth)fit();
   else transform();
   lastWidth=cw;dirty=false;
  }
  new ResizeObserver(()=>{if(canvas.clientWidth&&(canvas.clientWidth!==lastWidth||canvas.clientHeight!==height))draw()}).observe(canvas);


  return {draw,fit};
 }
 const {draw,fit}=view==='graph'?graphRenderer():treeRenderer();
 if(location.hash)document.body.dataset.page='map';
 else page('map');
 return {read,address,update(next,items,id,now,scope){
  focus=id;progress=now;
  if(document.body.dataset.page==='map'&&location.hash)page('map');
  if(next!==nodes){
   if(scope!==filter||nodes.size!==next.size){dirty=true}
   if(scope!==filter){branch=null;viewKey=''}
   nodes=next;all=items;filter=scope;index=graphIndex(nodes,all,manual);
   if(dialog.open)dialog.close();
  }
  $('readerLinks').hidden=!nodes.has(focus);
  if(document.body.dataset.page==='map')draw();
 }};
}
