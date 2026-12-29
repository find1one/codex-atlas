'use strict';
// The form and the server use exactly the same parser.
function parseTreeRules(text){
 if(typeof text!=='string'||text.length>8000)throw Error('规则最多 8000 字');
 const paths=[],seen=new Set();
 for(const [i,raw] of text.split(/\r?\n/).entries()){
  const line=raw.trim();
  if(!line)continue;
  const fail=reason=>{throw Error('第 '+(i+1)+' 行'+reason)};
  const pair=line.match(/^(.+?)(?:的(?:课程的?)?(?:架构|结构)(?:是|为)|[：:])\s*(.*)$/);
  const rows=pair?pair[2].split(/[、，,]/).map(s=>pair[1]+' > '+s):[line];
  for(const row of rows){
   const parts=row.split(/[>＞›]/).map(s=>s.trim());
   if(parts.some(s=>!s||s.length>80))fail('的每级名称需为 1 至 80 字');
   if(parts.length>8)fail('最多支持 8 层');
   if(['all','waiting','__proto__','constructor','prototype'].includes(parts[0]))fail('的根节点名称已被占用');
   const path=parts.join(' > ');
   if(seen.has(path))fail('与已有路径重复');
   seen.add(path);paths.push(path);
  }
 }
 if(!paths.length)throw Error('请至少指定一个栏目');
 if(paths.length>160)throw Error('最多支持 160 条路径');
 return paths;
}
function suggestedTreeRules(text){
 const out=[];
 for(const piece of text.split(/[。；;\n]/)){
  const m=piece.match(/(?:^|[，,])\s*([^，,。：:]{1,35}?)的(?:课程的?)?(?:架构|结构)(?:是|为|：|:)\s*([^。；;]+)/);
  if(!m&&/^[^：:，,]{1,30}[：:][^：:]*[、，,]/.test(piece)){out.push(piece.trim());continue}
  if(m&&/[、，,]/.test(m[2]))out.push(m[1].trim()+'：'+m[2].trim());
 }
 return out.join('\n');
}
if(typeof module!=='undefined')module.exports={parseTreeRules,suggestedTreeRules};
