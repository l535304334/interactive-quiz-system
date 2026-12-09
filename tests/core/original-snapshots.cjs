"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const {spawn}=require("node:child_process");
const {setTimeout:delay}=require("node:timers/promises");
const artifact=path.resolve(process.argv[2]);
const dir=fs.mkdtempSync(path.resolve(__dirname,"../evidence/ui-"));
const edge="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const userData=path.join(dir,"browser");
const file=path.join(dir,"practice-preview.html");
const injection = "\naddEventListener(\"load\",async()=>{\n  try {\n    let api,handle;\n    async function start(){\n      const authority={};\n      api=await connectInternalWorkspace(authority,()=>{});\n      handle=startPracticeSession(authority,internalWorkspace,internalSession);\n      windowsPractice=handle;\n    }\n    const port=()=>api.practice(internalSession);\n    windowsLicenseState=async()=>btoa(\"synthetic-test-license\");\n    activateWindowsBytes=async()=>start();\n    window.uiSnapshots={\n      async state(){return {snapshots:await port().listSnapshots(),doc:(await port().backup()).learning};},\n      async next(){const v=await port().view();await port().saveRoutineSettings({...v.settings,dailyGoal:(v.settings.dailyGoal+1)%9999},v.control);},\n      async capture(){return port().createSnapshot((await port().view()).control);},\n      async corrupt(id){const db=await storageRequest(indexedDB.open(storageName));try{const tx=db.transaction(\"journal\",\"readwrite\");const done=new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onerror=fail;});const store=tx.objectStore(\"journal\");const key=[internalWorkspace,\"$snapshot:\"+id];const pack=await storageRequest(store.get(key));pack.digest=\"0\".repeat(64);await storageRequest(store.put(pack,key));await done;}finally{db.close();}},\n      async fill(n){for(let i=0;i<n;i++){await this.next();await this.capture();}},\n      failIndexOnce(){\n        const put=IDBObjectStore.prototype.put;\n        IDBObjectStore.prototype.put=function(value,key){\n          if(Array.isArray(key)&&key[1]===\"$snapshot-index\"){\n            IDBObjectStore.prototype.put=put;\n            throw new DOMException(\"Synthetic write failure\",\"QuotaExceededError\");\n          }\n          return put.call(this,value,key);\n        };\n      },\n      async captureFailure(){try{await this.capture();return false;}catch{return true;}},\n      holdExport(){const prior=downloadInternalJson;downloadInternalJson=async()=>{downloadInternalJson=prior;await new Promise(ok=>window.releaseExport=ok);return \"synthetic.json\";};},\n      holdCapture(){const prior=packInternalBackup;packInternalBackup=async(...args)=>{packInternalBackup=prior;await new Promise(ok=>window.releaseCapture=ok);return prior(...args);};}\n    };\n    await start();\n  } catch(error){document.body.dataset.testError=error.message;}\n},{once:true});\n";
const html=fs.readFileSync(artifact,"utf8");
const marker="\n})();\n</script>";
assert.equal(html.split(marker).length,2);
fs.writeFileSync(file,html.replace(marker,()=>injection+marker));
const browser=spawn(edge,["--headless=new","--no-first-run","--disable-gpu","--disable-component-update","--disable-background-networking",
    "--proxy-server=http://127.0.0.1:1","--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+userData,"about:blank"],
    {windowsHide:true,stdio:"ignore"});

async function wait(fn,reason) {
    for(let i=0;i<150;i++) {
        const value=await fn();
        if(value)return value;
        await delay(80);
    }
    throw Error(reason);
}
async function run() {
    const portFile=path.join(userData,"DevToolsActivePort");
    const port=await wait(()=>fs.existsSync(portFile)&&fs.readFileSync(portFile,"utf8").split(/\r?\n/)[0],"Edge failed to start");
    const pages=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
    const ws=new WebSocket(pages.find(page=>page.type==="page").webSocketDebuggerUrl);
    try {
        await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
        const pending=new Map();
        let id=0;
        ws.addEventListener("message",({data})=>{
            const result=JSON.parse(data);
            if(!pending.has(result.id)) return;
            const callback=pending.get(result.id);
            pending.delete(result.id);
            if(result.error)callback.reject(Error(result.error.message));
            else callback.resolve(result.result);
        });
        const send=(method,params={})=>new Promise((resolve,reject)=>{
            pending.set(++id,{resolve,reject});
            ws.send(JSON.stringify({id,method,params}));
        });
        const read=async expression=>{
            const result=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
            if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
            return result.result.value;
        };
        const click=selector=>read("document.querySelector("+JSON.stringify(selector)+").click()");
        const fileInput=async(selector,filename)=>{
            const {root}=await send("DOM.getDocument");
            const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector});
            assert.ok(nodeId);
            await send("DOM.setFileInputFiles",{nodeId,files:[filename]});
        };
        const size=(width,height,mobile=false)=>send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
        const saveImage=async name=>fs.writeFileSync(path.join(dir,name),Buffer.from((await send("Page.captureScreenshot",{format:"png"})).data,"base64"));
        await size(1120,790);
        await send("Page.navigate",{url:pathToFileURL(file).href});
        await wait(()=>read("document.querySelector('[data-practice-status]')?.dataset.state === 'READY' || document.body?.dataset.testError"),"Workspace did not load");
        assert.equal(await read("document.body.dataset.testError"),undefined);
        assert.equal(await read("document.querySelector('#practice-empty')?.hidden"),false,"Missing visible empty-bank import entry");
        const widthCheck=()=>read("document.documentElement.scrollWidth <= innerWidth");
        assert.equal(await widthCheck(),true);



        assert.ok(await read("document.querySelector('#internal-snapshots')"),"Snapshot controls missing");
        const expect=expression=>wait(()=>read(expression),expression);
        const snapCount=()=>read("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length");
        const prompt=()=>read("document.querySelector('[data-practice-question]').textContent");
        const state=()=>read("uiSnapshots.state()");
        await click("#practice-empty button");
        await click("#internal-snapshots summary");
        assert.equal(await snapCount(),0);
        async function replace(prompt) {
            const bank=path.join(dir,"snapshot-bank.json");
            fs.writeFileSync(bank,JSON.stringify({source:"快照合成题源",questions:[
                {id:"one",prompt,options:["对","错"],answer:"A"}]}));
            await fileInput("#internal-import",bank);
            await expect("document.querySelector('#internal-status').dataset.code==='IMPORT_PREVIEW'");
            await click("#internal-import-confirm");
            await expect("!document.querySelector('#internal-import').disabled && document.querySelector('[data-practice-question]').textContent==="+JSON.stringify(prompt));
        }
        await replace("快照之前");
        await read("uiSnapshots.holdExport()");
        await click("#internal-export");
        await expect("!!window.releaseExport");
        await delay(2200);
        assert.equal(await snapCount(),0);
        await read("window.releaseExport()");
        await expect("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length===1");
        await click("[name=practice-answer][value=A]");
        await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
        await click("#internal-snapshot-now");
        await expect("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length===2");
        const selected=(await state()).snapshots[0].id;
        await replace("新修订");
        await click("#internal-snapshot-now");
        await expect("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length===3");
        const open=()=>click("#internal-snapshot-list [data-snapshot-id='"+selected+"']");
        await open();
        await expect("document.querySelector('#internal-snapshot-review').open");
        assert.match(await read("document.querySelector('#internal-snapshot-summary').textContent"),/当前.*旧|当前.*恢复|当前.*快照/);
        assert.equal(await prompt(),"新修订");
        await click("#internal-snapshot-cancel");
        assert.equal(await prompt(),"新修订");
        await open();
        await expect("document.querySelector('#internal-snapshot-review').open");
        await read("uiSnapshots.next()");
        await click("#internal-snapshot-confirm");
        await expect("!document.querySelector('#internal-snapshot-review').open && document.querySelector('#internal-snapshot-status').textContent.includes('变化')");
        assert.equal(await prompt(),"新修订");
        await open();
        await expect("document.querySelector('#internal-snapshot-review').open");
        await read("uiSnapshots.holdCapture()");
        await click("#internal-snapshot-confirm");
        await expect("window.releaseCapture && document.querySelector('#internal-snapshot-cancel').disabled");
        assert.equal(await read("document.querySelector('#internal-snapshot-review').dispatchEvent(new Event('cancel',{cancelable:true}))"),false);
        assert.equal(await read("document.querySelector('#internal-snapshot-review').open"),true);
        await read("window.releaseCapture()");
        await expect("document.querySelector('#internal-status').dataset.code==='RESTORED'");
        assert.equal(await prompt(),"快照之前");
        assert.equal((await state()).doc.ledger.events.length,1);
        assert.equal((await state()).doc.projection.stats.objective.join("/"),"1/1");
        await read("uiSnapshots.fill(10)");
        assert.equal((await state()).snapshots.length,10);
        const preserved=(await state()).snapshots.map(s=>s.id);
        assert.equal(new Set(preserved).size,10);
        await read("uiSnapshots.next()");
        await read("uiSnapshots.failIndexOnce()");
        assert.equal(await read("uiSnapshots.captureFailure()"),true);
        assert.deepEqual((await state()).snapshots.map(s=>s.id),preserved);
        await read("uiSnapshots.next()");
        await read("uiSnapshots.capture()");
        const trimmed=(await state()).snapshots.map(s=>s.id);
        assert.equal(trimmed.length,10);
        assert.equal(trimmed.includes(preserved.at(-1)),false);
        await send("Page.reload");
        await expect("document.querySelector('[data-practice-status]').dataset.state==='READY'");
        await click("#original-bottom [data-open-study]");
        if (!await read("document.querySelector('#internal-snapshots').open")) await click("#internal-snapshots summary");
        await expect("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length===10");
        await read("document.querySelector('#internal-snapshots').scrollIntoView({block:'start'})");
        await saveImage("original-snapshots.png");
        await size(390,844,true);
        await expect("document.documentElement.scrollWidth<=innerWidth");
        await read("document.querySelector('#internal-snapshots').scrollIntoView({block:'start'})");
        await saveImage("original-snapshots-mobile.png");
        await read("uiSnapshots.corrupt("+JSON.stringify(trimmed.at(-1))+")");
        await click("#internal-snapshot-list [data-snapshot-id='"+trimmed.at(-1)+"']");
        await expect("document.querySelector('#internal-snapshot-status').textContent.includes('快照操作失败')");
        assert.equal(await read("document.querySelector('#internal-snapshot-review').open"),false);
        assert.equal(await prompt(),"快照之前");
        console.log(JSON.stringify({result:"PASS",evidence:dir,automatic:true,waitWhileBusy:"PASS",retention:10,atomicPrune:true,cancel:true,stalePreview:"rejected",corrupt:"rejected",restore:"1/1",restart:true}));
    } finally { ws.close(); }
}
run().catch(error=>{
    fs.writeFileSync(path.join(dir,"failure.json"),JSON.stringify({error:error.stack}));
    console.error(error.stack);process.exitCode=1;
}).finally(()=>browser.kill());
