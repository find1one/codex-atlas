'use strict';
const assert=require('node:assert/strict');
const {parseTreeRules,suggestedTreeRules}=require('./rules');
const {ruleView,projectTree}=require('./app');
const {queue}=require('./sync');
const {classifier}=require('./forest');
const review=require('./review');
const rules=parseTreeRules('第一门：定义、方法、为什么、改进\n第二门 > 定义\n第二门 > 例题 > 计算题');
assert.equal(rules.length,6);
assert.equal(suggestedTreeRules('两门课程的cheatpaper，第一门的课程的架构是 定义、方法、为什么、改进'),'第一门：定义、方法、为什么、改进');
for(const bad of ['', '课程 > ', '课程：方法、方法','a > > b'])assert.throws(()=>parseTreeRules(bad));
const project={rulePaths:rules,name:'课程',goal:'复习',auto:false};
const data={items:[{name:'notes',id:'a',rows:[
 {time:'1',q:'分类',a:'项目记录｜第一门 > 定义｜已完成｜一｜主线\n项目记录｜第二门 > 定义｜已完成｜二｜主线'},
 {time:'2',q:'分类',a:'项目记录｜原分类 > 例子｜已完成｜三｜主线\n项目记录｜错误 > 类别｜已完成｜四｜主线'},
 {time:'3',q:'未审阅',a:'内容'}
]}]};
async function test(){
 let stored;
 const model={...review,folder:__filename,store:(_,obj)=>stored=obj,call:async prompt=>{
  assert(prompt.includes('第一门 > 为什么'));
  return {results:[{i:1,tree:'9'},{i:0,tree:'3'}]};
 }};
 const forest=classifier(model,project);
 const q=queue(()=>{},{project,review:model,forest,db:{entries:{}}});
 assert.equal(q.attach(data).sync.unsorted,2);
 const batch=forest.batch();
 await forest.run(batch);
 assert.equal(Object.keys(stored).length,2);
 assert.equal(q.attach(data).sync.unsorted,0);
 const view=ruleView(data.items,rules,{});
 const map=projectTree(view.view,{},{},rules);
 assert.equal(map.nodes.get(rules[0]).refs[0].e.summary,'一');
 assert.equal(map.nodes.get(rules[4]).refs[0].e.summary,'二');
 assert.equal(map.nodes.get(rules[2]).refs[0].e.summary,'三');
 assert.equal(map.nodes.get(rules[5]).refs.length,0);
 assert.equal(map.nodes.size,9);
 assert.equal(view.results.filter(r=>!r.dest).length,2);
 const manual=ruleView(data.items,rules,{[view.results.at(-1).e.resultId]:rules[5]});
 assert.equal(projectTree(manual.view,{},{},rules).nodes.get(rules[5]).refs.length,1);
 project.rulePaths=['其他 > 栏目'];
 assert.equal(q.attach(data).sync.unsorted,4);
 project.rulePaths=null;
 assert.equal(q.attach(data).sync.unsorted,4);
 project.rulePaths=rules;
 assert.equal(q.attach(data).sync.unsorted,0);
 q.close();
 console.log('PASS: rule parsing, empty branches, exact paths, invalid model output, manual placement, cache isolation');
}
test().catch(e=>{console.error(e);process.exitCode=1});
