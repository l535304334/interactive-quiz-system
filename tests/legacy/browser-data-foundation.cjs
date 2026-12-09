// Generates a synthetic-only page in a new temp profile; never opens the user's HTML/profile.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const privateHtmlPath = path.join(__dirname, '../../[题库]交互式刷题页面.html');
if (!fs.existsSync(privateHtmlPath)) {
  console.log('SKIP: Private single-HTML baseline is excluded from public repository.');
  process.exit(0);
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tiku-synthetic-e2e-'));
let html = fs.readFileSync(privateHtmlPath, 'utf8');
const questions = [0,1,2].map(id=>({id,source:'Synthetic',qnum:String(id+1),subnum:'',question:'Synthetic question '+id,options:['First','Second'],answer:'A',answerText:'First'}));
html = html.replace(/const ALL_QUESTIONS = [^\r\n]+/, 'const ALL_QUESTIONS = '+JSON.stringify(questions)+';');
html = html.replace("initApp().catch", "globalThis.probe = { buildSnapshotData, normalizeImportPayload, currentBundle, overwriteImport, mergeImport, applyBundle, saveSnapshot, readSnapshot, prepareLegacyMigration, lsSet, get state(){return state} };\ninitApp().catch");
const fixture=path.join(temp,'synthetic.html');
fs.writeFileSync(fixture,html);
const child=spawn(edge,['--headless=new','--no-first-run','--disable-background-networking','--disable-component-update','--remote-debugging-port=0','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let socket;
let passed=0;
async function main(){
  const portFile=path.join(temp,'profile','DevToolsActivePort');
  for(let n=0;!fs.existsSync(portFile)&&n<100;n++)await pause(100);
  assert.ok(fs.existsSync(portFile),'Edge CDP starts');
  const port=fs.readFileSync(portFile,'utf8').split('\n')[0];
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let seq=0;
  const pending=new Map(), errors=[];
  socket.onmessage=event=>{const msg=JSON.parse(event.data);if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text);if(msg.id){const p=pending.get(msg.id);pending.delete(msg.id);msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);}};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
  const evaluate=async(expression,awaitPromise=false)=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  async function check(name,expr){assert.equal(await evaluate(expr),true,name);console.log('PASS '+name);passed++;}
  async function ready(){for(let n=0;n<100;n++){if(await evaluate('!!globalThis.probe && document.querySelectorAll("#qOptions .option").length>0'))return;await pause(100);}throw new Error('page startup timed out');}
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await cdp('Page.navigate',{url:pathToFileURL(fixture).href});await ready();
  await check('file offline startup uses synthetic-only bank','probe.state.questions.length===3 && probe.state.questions.every(q=>q.source==="Synthetic")');
  await evaluate('document.querySelectorAll("#qOptions .option")[1].click()');
  await check('wrong answer persists wrong count and SRS','probe.state.wrongCountMap[0]===1 && probe.state.srsMap[0].interval===1');
  await evaluate('document.querySelector("#btnStar").click()');
  await cdp('Page.reload');await ready();
  await check('reload restores wrong and favorite','probe.state.wrongCountMap[0]===1 && probe.state.favSet.has(0)');
  await evaluate('globalThis.savedBackup=JSON.parse(JSON.stringify(probe.buildSnapshotData(true)));probe.applyBundle(probe.overwriteImport(probe.currentBundle(),{questions:[],sources:[]}).bundle)');
  await cdp('Page.reload');await pause(500);
  await check('empty bank remains empty after real reload','probe.state.questions.length===0 && probe.state.sources.length===0');
  // savedBackup is lost on reload; use a synthetic backup file through the actual FileReader UI.
  const backup=path.join(temp,'synthetic-backup.json');
  fs.writeFileSync(backup,JSON.stringify({questions,wrong:[0],done:[0],fav:[0],wrongCount:{0:3},sources:['Synthetic']}));
  async function importFile(merge){
    await evaluate('document.querySelector("#mergeImport").checked='+merge);
    const doc=await cdp('DOM.getDocument');const node=await cdp('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#importFile'});
    await cdp('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[backup]});
    for(let n=0;n<50;n++){if(await evaluate('document.querySelector("#dlgConfirm").open'))break;await pause(100);}
    await evaluate('document.querySelector("#cfOk").click()');await pause(150);
  }
  await importFile(false);
  await check('FileReader restore with confirmation','probe.state.questions.length===3 && probe.state.wrongCountMap[0]===3');
  await importFile(true);await importFile(true);
  await check('repeat FileReader merge is idempotent','probe.state.wrongCountMap[0]===3');
  await check('versioned full backup validates','probe.normalizeImportPayload(probe.buildSnapshotData(true)).schemaVersion===1');
  await evaluate('globalThis.originalCreateURL=URL.createObjectURL;URL.createObjectURL=(blob)=>{globalThis.exportBlob=blob;return originalCreateURL(blob)};document.querySelector("[data-action=data-export]").click()');
  assert.equal(await evaluate('exportBlob.text().then(text=>{const data=JSON.parse(text);return data.schemaVersion===1&&data.wrongCount[0]===3&&"dailyHistory" in data&&"alarm" in data})',true),true);
  console.log('PASS actual export Blob contains complete versioned data');passed++;
  await check('failed restore keeps browser state and committed storage','(()=>{const raw=localStorage.getItem("tiku_data_v1"),before=JSON.stringify(probe.buildSnapshotData(true)),original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==="tiku_data_v1")throw new Error("synthetic write denied");return original.call(this,key,value)};let rejected=false;try{probe.applyBundle(probe.overwriteImport(probe.currentBundle(),{questions:[],sources:[]}).bundle)}catch{rejected=true}finally{Storage.prototype.setItem=original}return rejected&&localStorage.getItem("tiku_data_v1")===raw&&JSON.stringify(probe.buildSnapshotData(true))===before})()');
  await check('snapshot saves and reads','probe.saveSnapshot(probe.buildSnapshotData()) && probe.readSnapshot(JSON.parse(localStorage.getItem("tiku_data_v1")).values.snapIndex.at(-1)).wrongCount[0]===3');
  await evaluate('document.querySelectorAll("#qOptions .option")[0].click()');await pause(1100);
  await check('correct answer still auto advances','probe.state.doneSet.has(1) && document.querySelector("#qText").textContent==="Synthetic question 2"');
  await evaluate('document.querySelector("[data-action=open-report]").click()');
  await check('report still renders four charts','document.querySelector("#dlgReport").open && document.querySelectorAll("#reportBody canvas").length===4');
  await evaluate('document.querySelector("#dlgReport [data-action=close-dialog]").click()');
  await evaluate('document.querySelector("#btnExam").click();document.querySelector("[data-action=exam-start]").click();document.querySelector("[data-action=exam-pick]").click();document.querySelector("[data-action=exam-submit]").click()');
  await check('exam still submits and renders result','!!document.querySelector(".exam-result")');
  assert.deepEqual(errors,[],'no browser exceptions');console.log('PASS no browser exceptions');passed++;
  console.log(JSON.stringify({passed,failed:0,browser:(await cdp('Browser.getVersion')).product,fixture:temp}));
  await cdp('Browser.close');
}
const timeout=setTimeout(()=>{console.error('Browser test timeout');child.kill();process.exit(1);},45000);
main().catch(error=>{console.error(error);process.exitCode=1;child.kill();}).finally(()=>{clearTimeout(timeout);if(socket)socket.close();});
