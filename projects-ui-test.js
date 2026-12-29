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
require('./projects-test')(async(url,primary,beta)=>{
 const {targetId}=(await send('Target.createTarget',{url:'about:blank'})).result;
 const {sessionId}=(await send('Target.attachToTarget',{targetId,flatten:true})).result;
 await send('Runtime.enable',{},sessionId);
 const run=async expression=>{
  const r=(await send('Runtime.evaluate',{expression,returnByValue:true},sessionId)).result;
  return r?.result?.value;
 };
 await send('Page.enable',{},sessionId);
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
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
 await choose(beta);
 await wait(ready(beta)+" && fullMode.getAttribute('aria-pressed')==='true' && tree.innerText.includes('Beta') && !tree.innerText.includes('Alpha')");
 await run("projectSettings.click();projectName.value='Renamed';projectGoal.value='Changed goal';projectSave.click()");
 await wait("!projectDialog.open && projectPicker.selectedOptions[0].text.startsWith('Renamed')");
 await choose(primary);
 await wait(ready(primary)+" && goalMode.getAttribute('aria-pressed')==='true' && !tree.innerText.includes('Beta')");
 await choose(beta);
 await wait(ready(beta)+" && projectPicker.selectedOptions[0].text.startsWith('Renamed')");
 await run('projectSettings.click()');
 await wait("projectGoal.value==='Changed goal' && !projectAuto.checked");
 console.log('PASS: legacy preferences, narrow layout, switching twice, independent settings');
 await send('Browser.close');clearTimeout(timer);
}).catch(e=>{console.error(e);browser.kill();process.exit(1)});
