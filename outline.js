'use strict';
function createOutline({roots,groups,evidence}){
 const paths=Object.keys(groups);
 const sources=new Map(),rank=new Map(roots.map((r,i)=>[r,i]));
 const prefix=new Map();
 for(const dest of paths){
  const parts=dest.split(' > ');
  for(let i=1;i<=parts.length;i++){
   const name=parts.slice(0,i).join(' > ');
   if(!rank.has(name))rank.set(name,rank.size);
  }
  for(const src of groups[dest]){
   if(sources.has(src))throw Error('Duplicate source '+src);
   sources.set(src,dest);
   const labels=src.split(' > ');
   for(let i=2;i<labels.length;i++){
    const key=labels.slice(0,i).join(' > ');
    if(!prefix.has(key))prefix.set(key,dest);
    else if(prefix.get(key)!==dest)prefix.set(key,null);
   }
  }
 }
 function route(path){
  if(rank.has(path))return path;
  if(sources.has(path))return sources.get(path);
  const parts=path.split(' > ');
  for(let i=parts.length-1;i>=2;i--){
   const parent=parts.slice(0,i).join(' > ');
   if(groups[parent])return parent;
   if(rank.has(parent))return path;
   if(prefix.get(parent))return prefix.get(parent);
  }
  const matches=[...rank.keys()].filter(p=>p.endsWith(' > '+parts[0]));
  if(matches.length===1)return matches[0]+' > '+parts.slice(1).join(' > ');
  const root=roots.find(r=>r.replace(/^\d+\.\s*/,'')===parts[0]);
  return root?[root,...parts.slice(1)].join(' > '):path;
 }
 function project(item,key){
  if(!item)return null;
  return {...item,entries:item.entries.map(e=>{
   const path=route(e.path);
   return {...e,sourcePath:e.path,path,table:evidence?.[key]?.[path],rank:path.split(' > ').map((_,i,a)=>rank.get(a.slice(0,i+1).join(' > '))??rank.size)};
  }),quotes:Object.fromEntries(Object.entries(item.quotes||{}).map(([k,v])=>[route(k),v]))};
 }
 return {project,paths,route};
}
module.exports={createOutline,...createOutline(require('./outline.json'))};
