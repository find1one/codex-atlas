const {spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-browser-'));
const chrome=process.env.CHROME_PATH||(process.platform==='darwin'
 ?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
 :'C:/Program Files/Google/Chrome/Application/chrome.exe');
const browser=spawn(chrome,['--headless=new','--disable-background-networking','--no-first-run','--no-default-browser-check','--disable-sync','--remote-debugging-pipe','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe','pipe','pipe']});
browser.stderr.resume();
browser.once('close',()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));
const pending=new Map();let seq=0,buf='';
browser.stdio[4].setEncoding('utf8').on('data',part=>{
 buf+=part;
 while(buf.includes('\0')){
  const end=buf.indexOf('\0'),msg=JSON.parse(buf.slice(0,end));buf=buf.slice(end+1);
  if(msg.method==='Runtime.exceptionThrown')console.error(msg.params.exceptionDetails.exception?.description);
  if(msg.method==='Runtime.consoleAPICalled'&&msg.params.type==='error')console.error(msg.params.args.map(a=>a.description));
  if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id)}
 }
});
function send(method,params={},sessionId){
 return new Promise(resolve=>{pending.set(++seq,resolve);browser.stdio[3].write(JSON.stringify({id:seq,method,params,sessionId})+'\0')});
}
const timer=setTimeout(()=>{browser.kill();process.exit(1)},30000);
require('./projects-test')(async(url,primary,beta,empty)=>{
 const {targetId}=(await send('Target.createTarget',{url:'about:blank'})).result;
 const {sessionId}=(await send('Target.attachToTarget',{targetId,flatten:true})).result;
 await send('Runtime.enable',{},sessionId);
 const run=async expression=>{
  const r=(await send('Runtime.evaluate',{expression,returnByValue:true},sessionId)).result;
  return r?.result?.value;
 };
 await send('Page.enable',{},sessionId);
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
  if(!localStorage.getItem('atlas.view'))localStorage.setItem('atlas.view','tree');
  window.chrome??={};window.chrome.webview={postMessage(){}};
  if(!localStorage.getItem('atlas.semantic.v1'))localStorage.setItem('atlas.semantic.v1',JSON.stringify({mode:'goal'}));
 `},sessionId);
 await send('Emulation.setDeviceMetricsOverride',{width:330,height:600,deviceScaleFactor:1,mobile:false},sessionId);
 await send('Page.navigate',{url},sessionId);
 async function wait(expression){
  for(let i=0;i<90;i++){
   if(await run(expression))return;
   await new Promise(r=>setTimeout(r,100));
  }
  throw Error('Timed out: '+expression+' '+await run('document.body.innerText.slice(0,150)'));
 }
 const ready=id=>"document.querySelector('#projectPicker')?.value==='"+id+"' && document.querySelector('#tree button')";
 const choose=id=>run("projectPicker.value='"+id+"';projectPicker.dispatchEvent(new Event('change'))");
 await wait(ready(primary)+" && goalMode.getAttribute('aria-pressed')==='true' && document.body.scrollWidth<=innerWidth");
 await wait("document.querySelector('.node') && canvas.clientHeight>100");
 await run("document.querySelector('.node').click();plus.click();window.camera=world.style.transform;document.querySelectorAll('.node')[1].click()");
 await wait("document.body.dataset.page==='read' && view.clientWidth>250");
 await run("readerLinks.click();targetNode.selectedIndex=1;linkForm.requestSubmit()");
 await wait("relations.open && neighbors.textContent.includes('手动')");
 await run("dismiss.click();backMap.click()");
 await wait("document.body.dataset.page==='map' && world.style.transform===window.camera");
 console.log('PASS: drill, read, add relation, return to same zoom');
 await choose(beta);
 await wait(ready(beta)+" && fullMode.getAttribute('aria-pressed')==='true' && tree.innerText.includes('Beta') && !tree.innerText.includes('Alpha')");
 await run("manageTrees.click();resultList.querySelectorAll('input')[1].checked=false;resultList.querySelector('input').checked=true;destination.value='插件甲';moveResults.click()");
 await wait("!treePicker.hidden && treePicker.options.length===3 && tree.innerText.includes('插件甲')");
 await run("manageTrees.click();forestSource.value='待识别';forestSource.onchange();resultList.querySelector('input').checked=true;destination.value='插件乙';moveResults.click();goalMode.click()");
 await wait("tree.innerText.includes('插件甲') && tree.innerText.includes('插件乙') && document.body.scrollWidth<=innerWidth");
 await wait("document.querySelectorAll('.node').length===2 && document.querySelectorAll('.hierarchy').length===2");
 await run("allLevels.click()");
 await wait("document.querySelectorAll('.node').length===6 && document.querySelectorAll('.hierarchy').length===6");
 await run("direction.click()");
 await wait("document.querySelectorAll('.node').length===6 && direction.textContent.includes('纵向')");
 await run("document.querySelector('.node').dispatchEvent(new MouseEvent('contextmenu'))");
 await wait("neighbors.textContent.includes('同轮')");
 await run("dismiss.click();allLevels.click();direction.click();catalog.click()");
 console.log('PASS: strict layout, expand all, rotate, cross-tree details');
 await run("treePicker.value='插件乙';treePicker.onchange()");
 await wait("!tree.innerText.includes('插件甲') && briefText.textContent==='第二项'");
 await run("fullMode.click()");
 await run("projectSettings.click();projectName.value='Renamed';projectGoal.value='Changed goal';projectSave.click()");
 await wait("!projectDialog.open && projectPicker.selectedOptions[0].text.startsWith('Renamed')");
 await choose(primary);
 await wait(ready(primary)+" && goalMode.getAttribute('aria-pressed')==='true' && !tree.innerText.includes('Beta')");
 await choose(beta);
 await wait(ready(beta)+" && projectPicker.selectedOptions[0].text.startsWith('Renamed')");
 await wait("treePicker.value==='插件乙' && briefText.textContent==='第二项'");
 await run("manageTrees.click();resultList.querySelector('input').checked=true;destination.value='插件甲';moveResults.click()");
 await wait("treePicker.hidden && tree.innerText.includes('Beta')");
 console.log('PASS: split, goals, filter, persisted manual routing, merge');
 await run('projectSettings.click()');
 await wait("projectGoal.value==='Changed goal' && !projectAuto.checked");
 console.log('PASS: legacy preferences, narrow layout, switching twice, independent settings');
 await run("explicitMode.click();projectGoal.value='第一门的课程的架构是定义、方法、为什么、改进';extractRules.click()");
 await wait("treeRules.value==='第一门：定义、方法、为什么、改进'");
 await run("sampleRules.click();projectSave.click()");
 await wait("!projectDialog.open && !inboxButton.hidden && inboxButton.textContent.includes('2') && tree.textContent.includes('为什么') && !tree.textContent.includes('插件甲')");
 await run("atlasHome.click();allLevels.click();inboxButton.click()");
 await wait("ruleInbox.open && inboxRows.querySelectorAll('select').length===2 && document.querySelectorAll('.node').length===9");
 await run("inboxRows.querySelector('select').selectedIndex=1;inboxRows.querySelector('select').onchange();inboxClose.click()");
 await wait("inboxButton.textContent.includes('1')");
 await run("location.reload()");
 await wait("document.querySelector('#inboxButton')?.textContent.includes('1') && document.body.scrollWidth<=innerWidth");
 await run("projectSettings.click()");
 await wait("explicitMode.checked && treeRules.value.includes('课程二')");
 await run("modelMode.click();projectSave.click()");
 await wait("!projectDialog.open && inboxButton.hidden && document.querySelector('.node')?.textContent.includes('插件甲') && !document.querySelector('.node')?.textContent.includes('课程')");
 console.log('PASS: explicit setup, preview, manual assignment, reload, restore automatic mode');
 await choose(empty);
 await wait(ready(empty)+" && !inboxButton.hidden && document.querySelectorAll('.node').length===2");
 await run("allLevels.click()");
 await wait("document.querySelectorAll('.node').length===7 && world.textContent.includes('为什么') && world.textContent.includes('公式')");
 console.log('PASS: empty project displays initial user outline');
 for(const view of ['graph','outline','tree']){
  await run("atlasView.value='"+view+"';atlasView.onchange()");
  await wait(ready(empty)+" && document.body.dataset.view==='"+view+"'");
  if(view==='outline'){
   await wait("document.querySelector('aside').offsetWidth>0 && document.querySelector('article').offsetWidth>0 && toggleTree.offsetWidth>0");
   await run("toggleTree.click()");
   await wait("document.querySelector('aside').offsetWidth===0");
  }else{
   await wait("document.querySelectorAll('.node').length===2 && canvas.clientHeight>100");
   if(view==='graph'){
    await wait("linksToggle.offsetWidth>0 && !allLevels.offsetWidth");
    await run("document.querySelector('.node').dispatchEvent(new MouseEvent('mouseenter'))");
    await wait("document.querySelectorAll('.node').length===6");
   }else await wait("!linksToggle.offsetWidth && allLevels.offsetWidth>0");
  }
 }
 console.log('PASS: three switchable interfaces on a shared project');
 await send('Browser.close');clearTimeout(timer);
}).catch(e=>{console.error(e);browser.kill();process.exit(1)});
