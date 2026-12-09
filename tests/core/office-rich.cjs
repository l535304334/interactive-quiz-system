"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const {spawn}=require("node:child_process");
const {setTimeout:delay}=require("node:timers/promises");
const artifact=path.resolve(process.argv[2]);
const mode=process.argv[3];
const usesProcessProfile=["--crash-prepare","--crash-check"].includes(mode);
const evidenceRoot=path.resolve(__dirname,"../evidence");
const dir=usesProcessProfile && process.argv[7] ? fs.realpathSync(path.resolve(process.argv[7])) :
    fs.mkdtempSync(path.join(evidenceRoot,"ui-"));
assert.equal(path.dirname(dir),evidenceRoot);
if(usesProcessProfile) assert.match(path.basename(dir),/^process-/);
const edge="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const userData=path.join(dir,"browser");
const file=path.join(dir,"practice-preview.html");
const injection = "\n("+browserHarness.toString()+")("+JSON.stringify(mode==="--crash-check")+");\n";
function browserHarness(captureStartup) {
  async function readRestoreEvidence() {
    const db=await storageRequest(indexedDB.open(storageName));
    try {
      const tx=db.transaction(["control","sealed","receipts"],"readonly");
      const c=await storageRequest(tx.objectStore("control").get([internalWorkspace,"current"]));
      const bundle=await storageRequest(tx.objectStore("sealed").get([internalWorkspace,c.root.id]));
      const rows=await storageRequest(tx.objectStore("receipts").getAll());
      return {control:c,root:bundle?.head.manifest,receipts:rows.filter(r=>r.commandId.startsWith("R-"))};
    } finally {db.close();}
  }
  async function truncateRestoreMedia(reference) {
    const db=await storageRequest(indexedDB.open(storageName));
    try {
      const tx=db.transaction("sealed","readwrite");
      const done=new Promise((resolve,reject)=>{
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(tx.error ?? Error("Synthetic modification aborted"));
        tx.onerror=()=>reject(tx.error);
      });
      const store=tx.objectStore("sealed"), key=[internalWorkspace,reference.id];
      const sealed=await storageRequest(store.get(key));
      const asset=sealed.objects.find(item=>item.kind==="media");
      if (!asset) throw Error("Fixture root has no image bytes");
      const record=JSON.parse(asset.text);
      record.content=record.content.slice(0,-4);
      asset.text=serial(record);
      await storageRequest(store.put(sealed,key));
      await done;
      return asset.id;
    } finally {db.close();}
  }
  async function arrangeRestoreFault(api, vector, pack) {
    const data=await readInternalBackup(new File([serial(pack)],"candidate.json"));
    if (vector==="F06") {
      let binding, mediaId;
      const add=IDBObjectStore.prototype.add;
      try {
        IDBObjectStore.prototype.add=function(value,key) {
          if (this.name==="journal" && Array.isArray(key) && key[1].startsWith("prepared:")) binding=value.binding;
          if (this.name==="sealed") {
            value=structuredClone(value);
            const asset=value.objects.find(item=>item.kind==="media");
            if (!asset) throw Error("Fixture protection has no image bytes");
            const record=JSON.parse(asset.text);
            record.content=record.content.slice(0,-4);
            asset.text=serial(record);
            mediaId=asset.id;
          }
          return add.call(this,value,key);
        };
        await api.practice(internalSession).prepareRestore(data);
      } catch(error) {return {binding,mediaId,error:error.message};}
      finally {IDBObjectStore.prototype.add=add;}
      throw Error("Damaged protection reached the confirmation preview");
    }
    const prepared=await api.practice(internalSession).prepareRestore(data);
    const {binding}=prepared.prepared;
    const operations=api.maintenance();
    if (vector==="F01") return {binding};
    let next=await operations.begin(prepared.expected,prepared.prepared);
    if (vector==="F03") return {binding,checkpoint:next.phase};
    if (["F12","F13","F15"].includes(vector)) {
      next=await operations.verifyStaged(next);
      let mediaId;
      if (vector!=="F12") mediaId=await truncateRestoreMedia(binding.previous);
      if (vector==="F15") await truncateRestoreMedia(binding.protection);
      return {binding,checkpoint:next.phase,mediaId};
    }
    next=await operations.stage(next,prepared.objects);
    if (vector==="F04") return {binding,checkpoint:next.phase};
    if (vector==="F07") {next=await operations.verifyStaged(next);return {binding,checkpoint:next.phase};}
    if (vector==="F05") {
      const mediaId=await truncateRestoreMedia(binding.candidate);
      return {binding,checkpoint:next.phase,mediaId};
    }
    if (vector==="F16") {
      next=await operations.verifyStaged(next);
      return {binding,receipt:await operations.publish(next)};
    }
    if (vector!=="F08") throw Error("Unknown vector: "+vector);
    next=await operations.verifyStaged(next);
    const put=IDBObjectStore.prototype.put;
    let writesRefused=0;
    try {
      IDBObjectStore.prototype.put=function(value,key) {
        if (this.name==="control" && value.phase==="COMMITTED" && value.root.id===binding.candidate.id) {
          writesRefused++;
          throw new DOMException("Synthetic one-time publish write refusal","QuotaExceededError");
        }
        return put.call(this,value,key);
      };
      next=await operations.publish(next);
    } finally {IDBObjectStore.prototype.put=put;}
    return {binding,checkpoint:next.phase,writesRefused};
  }

  addEventListener("load",async()=>{
    try {
      let api;
      async function start() {
        const authority={};
        api=await connectInternalWorkspace(authority,()=>{});
        windowsPractice=startPracticeSession(authority,internalWorkspace,internalSession);
      }
      windowsLicenseState=async()=>btoa("synthetic-test-license");
      activateWindowsBytes=async()=>start();
      const beforeStart=captureStartup ? await readRestoreEvidence() : null;
      await start();
      window.uiImport={
        beforeStart,
        boot:crypto.randomUUID(),
        truncateMedia:truncateRestoreMedia,
        readPublished:()=>api.read(),
        async tryFavorite(){
          try {
            const snapshot=await api.read();
            const entry=snapshot.data.objects.find(x=>x.id==="learning");
            const q=JSON.parse(entry.text).catalog.questions[0];
            await api.practice(internalSession).toggleFavorite(questionKey(q));
            return "UNEXPECTED_WRITE";
          }catch(e){return e.message;}
        },
        async usePeerAuthority(){
          const authority={},epoch=await readInternalEpoch(internalWorkspace);
          verifiedWorkspaceAuthorities.set(authority,{domain:"commercial",workspace:internalWorkspace,owner:"other-tab",
            generation:1,epoch,permissions:["read","write","maintenance"]});
          api=bindWorkspaceAuthority(authority,internalWorkspace);
          await api.connect();
        },
        async stageForTest(expected,pack){
          try {
            const data=await readInternalBackup(new File([serial(pack)],"candidate.json"));
            await api.maintenance().stage(expected,internalRecords(data.learning,data.receipts,data.media));
            return "UNEXPECTED_WRITE";
          } catch(e) {return e.message;}
        },
        async takeForTest(expected){
          try {return {control:await api.maintenance().take(expected)};}catch(e){return {error:e.message};}
        },
        interruptAt(vector,binding) {
          const operations=api.maintenance();
          const get=IDBObjectStore.prototype.get, put=IDBObjectStore.prototype.put;
          let publicationStarted=false;
          if(vector==="F09") {
            IDBObjectStore.prototype.put=function interruptPublishTransaction(value,key) {
              const result=put.call(this,value,key);
              if(this.name==="control" && value.phase==="COMMITTED" && value.root.id===binding.candidate.id) debugger;
              return result;
            };
          } else {
            IDBObjectStore.prototype.put=function(value,key) {
              if(this.name==="control" && value.phase==="COMMITTED" && value.root.id===binding.candidate.id) publicationStarted=true;
              return put.call(this,value,key);
            };
            IDBObjectStore.prototype.get=function interruptDurableReceiptRead(key) {
              if(publicationStarted && this.name==="receipts" && this.transaction.mode==="readonly" && Array.isArray(key) && key[1]===binding.commandId) debugger;
              return get.call(this,key);
            };
          }
          void (async()=>{
            try {await operations.publish(await operations.head());}
            catch(error){document.body.dataset.testError=error.message;}
            finally {
              IDBObjectStore.prototype.put=put;
              IDBObjectStore.prototype.get=get;
            }
          })();
          return true;
        },
        workspaceStatus:()=>api.status(),
        restoreEvidence:readRestoreEvidence,
        async retryRestore(request) {
          const maintenance=api.maintenance();
          return maintenance.recover(await maintenance.head(),request);
        },
        arrangeRestoreFault:(vector,pack)=>arrangeRestoreFault(api,vector,pack),
        control:async()=>(await api.practice(internalSession).view()).control,
        backup:()=>api.practice(internalSession).backup(),
        async pack() {
          const {learning,receipts,media}=await api.practice(internalSession).backup();
          return packInternalBackup(learning,receipts,media);
        },
        failOnce() {
          const original=internalBackupData;
          internalBackupData=(...args)=>{
            internalBackupData=original;
            storageError("INTERNAL_SAMPLE_LIMIT");
          };
        }
      };
    } catch(error) {document.body.dataset.testError=error.message;}
  },{once:true});
}
const html=fs.readFileSync(artifact,"utf8");
const marker="\n})();\n</script>";
assert.equal(html.split(marker).length,2);
fs.writeFileSync(file,html.replace(marker,()=>injection+marker));
const activePortFile=path.join(userData,"DevToolsActivePort");
const priorPort=fs.existsSync(activePortFile) ? fs.readFileSync(activePortFile,"utf8") : null;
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
    const port=await wait(()=>{
        try {
            const current=fs.readFileSync(activePortFile,"utf8");
            if (current!==priorPort) return current.split(/\r?\n/)[0];
        }
        catch(error) {if (!["ENOENT","EBUSY"].includes(error.code)) throw error;}
    },"Edge failed to start");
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
        const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
            pending.set(++id,{resolve,reject});
            ws.send(JSON.stringify({id,method,params,sessionId}));
        });
        const read=async (expression,sessionId)=>{
            const result=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true},sessionId);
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
        if(mode!=="--crash-check") assert.equal(await read("document.querySelector('#practice-empty')?.hidden"),false,"Missing visible empty-bank import entry");
        const widthCheck=()=>read("document.documentElement.scrollWidth <= innerWidth");
        assert.equal(await widthCheck(),true);





        const ex=expression=>wait(()=>read(expression),expression);
        async function openPeerPage() {
            const {targetId}=await send("Target.createTarget",{url:"about:blank"});
            const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
            await send("Page.navigate",{url:pathToFileURL(file).href},sessionId);
            const remote=expression=>read(expression,sessionId);
            const ready=expression=>wait(()=>remote(expression),expression);
            await ready("!!window.uiImport && document.querySelector('[data-practice-status]').dataset.state==='READY'");
            return {targetId,remote,ready};
        }
        async function reload() {
            const nonce=await read("uiImport.boot");
            assert.ok(nonce,"Missing document startup marker");
            await send("Page.reload");
            await ex("!!document.body?.dataset.testError || !!window.uiImport && uiImport.boot!=="+JSON.stringify(nonce));
            assert.equal(await read("document.body.dataset.testError"),undefined);
        }
        const status=code=>ex(`document.querySelector('#internal-status').dataset.code===${JSON.stringify(code)} && !document.querySelector('#internal-import').disabled`);
        if(mode==="--crash-prepare" || mode==="--crash-check") {
            const [vector,original,candidate]=process.argv.slice(4,7);
            assert.ok(["F09","F10"].includes(vector));
            const originalPath=path.resolve(original), candidatePath=path.resolve(candidate);
            const a=JSON.parse(fs.readFileSync(originalPath,"utf8")), b=JSON.parse(fs.readFileSync(candidatePath,"utf8"));
            const metaPath=path.join(dir,"process-interruption.json");
            if(mode==="--crash-prepare") {
                await click("#practice-empty button");
                await fileInput("#internal-restore",originalPath);
                await status("RESTORE_PREVIEW");
                await click("#internal-restore-confirm");
                await status("RESTORED");
                const before=await read("uiImport.restoreEvidence()");
                assert.deepEqual(await read("uiImport.pack()"),a);
                const scenario=await read("uiImport.arrangeRestoreFault('F07',"+JSON.stringify(b)+")");
                assert.equal(scenario.checkpoint,"VERIFIED");
                await send("Debugger.enable");
                let pause;
                ws.addEventListener("message",event=>{
                    const incoming=JSON.parse(event.data);
                    if(incoming.method==="Debugger.paused") pause=incoming.params;
                });
                assert.equal(await read("uiImport.interruptAt("+JSON.stringify(vector)+","+JSON.stringify(scenario.binding)+")"),true);
                const checkpoint=await wait(()=>pause,"Browser did not stop at the requested restore point");
                const callback=checkpoint.callFrames[0].functionName;
                assert.equal(callback,vector==="F09"?"interruptPublishTransaction":"interruptDurableReceiptRead");
                const exited=new Promise(resolve=>browser.once("exit",(code,signal)=>resolve({code,signal})));
                assert.equal(browser.kill("SIGKILL"),true);
                const terminal=await exited;
                assert.equal(terminal.signal,"SIGKILL");
                fs.writeFileSync(metaPath,JSON.stringify({vector,before,scenario,window:callback,pid:browser.pid,terminal},null,2),{flag:"wx"});
                console.log(JSON.stringify({result:"STOPPED",vector,evidence:dir,pid:browser.pid,window:callback,terminal}));
                return;
            }
            const evidence=JSON.parse(fs.readFileSync(metaPath,"utf8"));
            assert.equal(evidence.vector,vector);
            assert.notEqual(evidence.pid,browser.pid);
            const atStartup=await read("uiImport.beforeStart");
            const restored=await read("uiImport.restoreEvidence()");
            const existing=atStartup.receipts.filter(r=>r.commandId===evidence.scenario.binding.commandId);
            if(vector==="F09" && atStartup.control.phase==="VERIFIED") {
                assert.deepEqual(atStartup.control.root,evidence.before.control.root);
                assert.equal(existing.length,0);
            } else {
                assert.equal(atStartup.control.phase,"COMMITTED");
                assert.deepEqual(atStartup.control.root,evidence.scenario.binding.candidate);
                assert.equal(existing.length,1);
                assert.equal(existing[0].outcome,"success");
            }
            assert.equal(restored.control.phase,"COMMITTED");
            assert.equal(restored.control.revision,evidence.before.control.revision+1);
            assert.equal(restored.control.epoch,evidence.before.control.epoch+1);
            const applied=restored.receipts.filter(r=>r.commandId===evidence.scenario.binding.commandId);
            assert.equal(applied.length,1);
            assert.equal(applied[0].outcome,"success");
            await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
            assert.deepEqual(await read("uiImport.pack()"),b);
            const {commandId,digest}=evidence.scenario.binding;
            const result=await read("uiImport.retryRestore("+JSON.stringify({commandId,digest})+")");
            const {currentRevision,...receipt}=result.receipt;
            assert.equal(currentRevision,restored.control.revision);
            assert.deepEqual(receipt,applied[0]);
            assert.deepEqual(await read("uiImport.restoreEvidence()"),restored);
            await click("[name=practice-answer][value=A]");
            await ex("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
            const after=await read("uiImport.pack()");
            assert.deepEqual(after.data.media,b.data.media);
            assert.equal(after.data.learning.ledger.events.length,b.data.learning.ledger.events.length+1);
            fs.writeFileSync(path.join(dir,"process-result.json"),JSON.stringify({result:"PASS",vector,mode:"SIGKILL of isolated Edge browser",termination:evidence,atStartup,restored,secondPid:browser.pid},null,2),{flag:"wx"});
            console.log(JSON.stringify({result:"PASS",vector,evidence:dir,mode:"browser process termination",initialPhase:atStartup.control.phase,receipt:receipt.outcome}));
            return;
        }
        if(process.argv[3]==="--restore-concurrency") {
            const [vector,original,candidate]=process.argv.slice(4,7);
            const a=JSON.parse(fs.readFileSync(original,"utf8")), b=JSON.parse(fs.readFileSync(candidate,"utf8"));
            await click("#practice-empty button");
            await fileInput("#internal-restore",path.resolve(original));
            await status("RESTORE_PREVIEW");
            await click("#internal-restore-confirm");
            await status("RESTORED");
            const old=await read("uiImport.restoreEvidence()");
            assert.deepEqual(await read("uiImport.pack()"),a);
            const {targetId,remote,ready}=await openPeerPage();
            assert.deepEqual(await remote("uiImport.pack()"),a);
            let scenario, end;
            if(vector==="F02") {
                await click("#original-bottom [data-open-study]");
                await fileInput("#internal-restore",path.resolve(candidate));
                await status("RESTORE_PREVIEW");
                await remote("document.querySelector('[name=practice-answer][value=A]').click()");
                await ready("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
                const changed=await remote("uiImport.pack()");
                assert.equal(changed.data.learning.ledger.events.length,a.data.learning.ledger.events.length+1);
                await click("#internal-restore-confirm");
                await status("DATA_ERROR");
                assert.match(await read("document.querySelector('#internal-status').textContent"),/CAS/);
                assert.deepEqual(await read("uiImport.pack()"),changed);
                end=await read("uiImport.restoreEvidence()");
                assert.equal(end.control.revision,old.control.revision+1);
                assert.equal(end.control.epoch,old.control.epoch);
                assert.deepEqual(end.receipts,old.receipts);
            } else {
                scenario=await read("uiImport.arrangeRestoreFault("+JSON.stringify(vector==="F07" ? "F07" : "F03")+","+JSON.stringify(b)+")");
                const stage=await read("uiImport.restoreEvidence()");
                const peerSnapshot=await remote("uiImport.readPublished()");
                assert.deepEqual(peerSnapshot.control.root,old.control.root);
                assert.deepEqual(peerSnapshot.data.head.manifest,old.root);
                if(vector==="F07") {
                    assert.equal(scenario.checkpoint,"VERIFIED");
                    const failure=await remote("uiImport.tryFavorite()");
                    assert.equal(failure,"MAINTENANCE");
                    assert.deepEqual(await read("uiImport.restoreEvidence()"),stage);
                } else if(vector==="F11") {
                    await remote("uiImport.usePeerAuthority()");
                    const call="uiImport.takeForTest("+JSON.stringify(stage.control)+")";
                    const attempts=await Promise.all([read(call),remote(call)]);
                    assert.equal(attempts.filter(x=>x.control).length,1);
                    assert.equal(attempts.filter(x=>x.error==="CAS").length,1);
                    const winner=attempts.find(x=>x.control).control;
                    assert.equal(winner.fence,stage.control.fence+1);
                    assert.equal((await read(call)).error,"CAS");
                    const late="uiImport.stageForTest("+JSON.stringify(stage.control)+","+JSON.stringify(b)+")";
                    assert.deepEqual(await Promise.all([read(late),remote(late)]),["CAS","CAS"]);
                    assert.deepEqual((await read("uiImport.restoreEvidence()")).control,winner);
                } else throw Error("Unknown concurrency vector "+vector);
                await send("Target.closeTarget",{targetId});
                await reload();
                await ex("!!window.uiImport && document.querySelector('#practice-picture')?.naturalWidth===64");
                end=await read("uiImport.restoreEvidence()");
                const completed=end.receipts.filter(r=>r.commandId===scenario.binding.commandId);
                assert.equal(completed.length,1);
                assert.equal(completed[0].outcome,vector==="F07" ? "success":"failure");
                assert.deepEqual(await read("uiImport.pack()"),vector==="F07" ? b:a);
            }
            fs.writeFileSync(path.join(dir,"restore-concurrency.json"),JSON.stringify({mode:"same-profile second browser tab",vector,old,end,scenario},null,2));
            console.log(JSON.stringify({result:"PASS",vector,evidence:dir,phase:end.control.phase,peer:"separate same-origin tab"}));
            return;
        }
        if(process.argv[3]==="--restore-vector") {
            const [vector,original,candidate]=process.argv.slice(4,7);
            const originalPath=path.resolve(original);
            const a=JSON.parse(fs.readFileSync(originalPath,"utf8")), b=JSON.parse(fs.readFileSync(candidate,"utf8"));
            assert.equal(a.schemaVersion,6);assert.equal(b.schemaVersion,7);
            assert.notEqual(a.digest,b.digest);
            await click("#practice-empty button");
            await fileInput("#internal-restore",originalPath);
            await status("RESTORE_PREVIEW");
            await click("#internal-restore-confirm");
            await status("RESTORED");
            await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
            assert.deepEqual(await read("uiImport.pack()"),a);
            const old=await read("uiImport.restoreEvidence()");
            const peer=vector==="F12" ? await openPeerPage() : null;
            const scenario=await read("uiImport.arrangeRestoreFault("+JSON.stringify(vector)+","+JSON.stringify(b)+")");
            if(vector==="F16") {
                assert.equal(scenario.receipt.outcome,"success");
                await reload();
                await ex("!!window.uiImport && document.querySelector('#practice-picture')?.naturalWidth===64");
                assert.deepEqual(await read("uiImport.pack()"),b);
                const saved=await read("uiImport.restoreEvidence()");
                assert.equal(saved.control.revision,old.control.revision+1);
                assert.equal(saved.control.epoch,old.control.epoch+1);
                const {commandId,digest}=scenario.binding;
                const request={commandId,digest};
                const altered={commandId,digest:(digest[0]==="0"?"1":"0")+digest.slice(1)};
                const safeRetry=obj=>"uiImport.retryRestore("+JSON.stringify(obj)+").then(v=>v,e=>e.message)";
                assert.equal(await read(safeRetry(altered)),"COMMAND_CONFLICT");
                assert.deepEqual(await read("uiImport.restoreEvidence()"),saved);
                assert.equal(await read("uiImport.truncateMedia("+JSON.stringify(saved.control.root)+")"),b.data.media[0].id);
                assert.equal(await read(safeRetry(request)),"RECOVERY_REQUIRED");
                await reload();
                await ex("!!window.uiImport");
                const end=await read("uiImport.restoreEvidence()");
                assert.deepEqual(end,saved);
                assert.equal((await read("uiImport.workspaceStatus()")).write,"RECOVERY_REQUIRED");
                assert.equal(await read("!!document.querySelector('#practice-picture')?.getAttribute('src')"),false);
                fs.writeFileSync(path.join(dir,"restore-vector.json"),JSON.stringify({mode:"synthetic Edge reload",vector,old,end,scenario,isolation:true},null,2));
                console.log(JSON.stringify({result:"PASS",vector,evidence:dir,phase:end.control.phase,receipt:"success remains; active root isolated"}));
                return;
            }
            const middle=await read("uiImport.restoreEvidence()");
            assert.deepEqual(middle.control.root,old.control.root);
            assert.equal(middle.control.revision,old.control.revision);
            assert.equal(middle.control.epoch,old.control.epoch);
            assert.equal(middle.receipts.some(r=>r.commandId===scenario.binding.commandId),false);
            if (["F03","F04","F05"].includes(vector)) assert.equal(scenario.checkpoint,"STAGING");
            if (["F08","F12","F13","F15"].includes(vector)) assert.equal(scenario.checkpoint,"ROLLBACK");
            if (vector==="F08") assert.equal(scenario.writesRefused,1);
            if (vector==="F06") assert.equal(scenario.error,"PROTECTION");
            if (["F05","F06","F13","F15"].includes(vector)) {
                assert.equal(scenario.mediaId,a.data.media[0].id);
                assert.equal(scenario.mediaId,b.data.media[0].id);
            }
            await reload();
            await ex("!!window.uiImport || !!document.body.dataset.testError");
            assert.equal(await read("document.body.dataset.testError"),undefined);
            const end=await read("uiImport.restoreEvidence()");
            const receipts=end.receipts.filter(r=>r.commandId===scenario.binding.commandId);
            if (peer) {
                const stale="uiImport.stageForTest("+JSON.stringify(middle.control)+","+JSON.stringify(b)+")";
                assert.equal(await peer.remote(stale),"STALE_CAPABILITY");
                await send("Target.closeTarget",{targetId:peer.targetId});
                assert.deepEqual(await read("uiImport.restoreEvidence()"),end);
            }
            if (vector==="F15") {
                assert.equal(end.control.phase,"RECOVERY_REQUIRED");
                assert.deepEqual(end.control.root,old.control.root);
                assert.equal(end.control.revision,old.control.revision);
                assert.equal(receipts.length,0);
                assert.equal((await read("uiImport.workspaceStatus()")).write,"RECOVERY_REQUIRED");
                assert.equal(await read("!!document.querySelector('#practice-picture')?.getAttribute('src')"),false);
            } else {
                await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
                const unchanged=["F01","F06"].includes(vector), advanced=vector==="F04";
                assert.deepEqual(await read("uiImport.pack()"),advanced ? b : a);
                assert.deepEqual(end.control.root,advanced ? scenario.binding.candidate : vector==="F13" ? scenario.binding.protection : old.control.root);
                assert.equal(end.control.revision,old.control.revision+(unchanged ? 0 : 1));
                assert.equal(end.control.epoch,old.control.epoch+(unchanged ? 0 : 1));
                assert.equal(receipts.length,unchanged ? 0 : 1);
                if (!unchanged) {
                    assert.equal(receipts[0].outcome,advanced ? "success" : "failure");
                    assert.deepEqual(receipts[0].root,end.control.root);
                    assert.equal(end.control.phase,advanced ? "COMMITTED" : "ABORTED");
                    assert.equal(receipts[0].reason,({F04:null,F05:"CORRUPT",F08:"PUBLISH_ABORT"})[vector] ?? (advanced ? null : "MISSING"));
                    const request={commandId:scenario.binding.commandId,digest:scenario.binding.digest};
                    const retried=await read("uiImport.retryRestore("+JSON.stringify(request)+")");
                    const {currentRevision,...receipt}=retried.receipt;
                    assert.equal(currentRevision,end.control.revision);
                    assert.deepEqual(receipt,receipts[0]);
                    assert.deepEqual(await read("uiImport.restoreEvidence()"),end);
                }
                await click("[name=practice-answer][value=A]");
                await ex("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
                const after=await read("uiImport.pack()");
                assert.equal(after.data.learning.ledger.events.length,(advanced ? b : a).data.learning.ledger.events.length+1);
                assert.deepEqual(after.data.media,(advanced ? b : a).data.media);
            }
            const result={result:"PASS",mode:"synthetic Edge reload",vector,scenario,old,middle,end,evidence:dir};
            fs.writeFileSync(path.join(dir,"restore-vector.json"),JSON.stringify(result,null,2));
            console.log(JSON.stringify({result:"PASS",vector,evidence:dir,phase:end.control.phase,revision:end.control.revision,epoch:end.control.epoch,receipt:receipts[0]?.outcome??null}));
            return;
        }
        if (process.argv[3]==="--recover-lost-receipt") {
            const file=path.resolve(process.argv[4]), backup=JSON.parse(fs.readFileSync(file,"utf8"));
            const before=await read("uiImport.control()");
            const oldEvidence=await read("uiImport.restoreEvidence()");
            await click("#practice-empty button");
            await fileInput("#internal-restore",file);
            await status("RESTORE_PREVIEW");
            await read(`(()=>{
                const add=IDBObjectStore.prototype.add, get=IDBObjectStore.prototype.get;
                let committed;
                IDBObjectStore.prototype.add=function(value,key) {
                    if(this.name==="receipts" && value.outcome==="success" && value.commandId.startsWith("R-")) committed=value.commandId;
                    return add.call(this,value,key);
                };
                IDBObjectStore.prototype.get=function(key) {
                    if(committed && this.name==="receipts" && this.transaction.mode==="readonly" && Array.isArray(key) && key[1]===committed)
                        throw new DOMException("Synthetic restore receipt read failure","UnknownError");
                    return get.call(this,key);
                };
            })()`);
            await click("#internal-restore-confirm");
            await ex("document.querySelector('#c1-result').dataset.code==='RESTORE_OUTCOME_UNKNOWN'");
            await reload();
            await ex("document.querySelector('#practice-picture')?.naturalWidth===64 && !!window.uiImport");
            const restored=await read("uiImport.control()");
            assert.equal(restored.revision,before.revision+1);
            assert.equal(restored.epoch,before.epoch+1);
            const saved=await read("uiImport.restoreEvidence()");
            const previous=new Set(oldEvidence.receipts.map(receipt=>receipt.commandId));
            const appended=saved.receipts.filter(receipt=>!previous.has(receipt.commandId));
            assert.equal(appended.length,1);
            assert.equal(appended[0].outcome,"success");
            const request={commandId:appended[0].commandId,digest:appended[0].digest};
            const result=await read("uiImport.retryRestore("+JSON.stringify(request)+")");
            const {currentRevision,...originalReceipt}=result.receipt;
            assert.equal(currentRevision,restored.revision);
            assert.deepEqual(originalReceipt,appended[0]);
            assert.deepEqual(await read("uiImport.restoreEvidence()"),saved);
            assert.deepEqual(await read("uiImport.pack()"),backup);
            await reload();
            await ex("document.querySelector('#practice-picture')?.naturalWidth===64 && !!window.uiImport");
            assert.deepEqual(await read("uiImport.control()"),restored);
            await click("[name=practice-answer][value=A]");
            await ex("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
            const after=await read("uiImport.pack()");
            assert.equal(after.data.learning.ledger.events.length,backup.data.learning.ledger.events.length+1);
            assert.deepEqual(after.data.media,backup.data.media);
            fs.writeFileSync(path.join(dir,"restore-receipt.json"),JSON.stringify({mode:"synthetic Edge reload",vector:"F10",before:oldEvidence,after:saved,receipt:originalReceipt,newerEvents:after.data.learning.ledger.events.length},null,2));
            console.log(JSON.stringify({result:"PASS",evidence:dir,vector:"F10 synthetic receipt-read failure",cold:"new browser document; one root and epoch change; same receipt on retry",media:"unchanged",continuedPractice:"saved"}));
            return;
        }
        if (process.argv[3]==="--restore-only") {
            const backup=JSON.parse(fs.readFileSync(process.argv[4],"utf8"));
            await click("#practice-empty button");
            await fileInput("#internal-restore",path.resolve(process.argv[4]));
            await status("RESTORE_PREVIEW");
            await click("#internal-restore-confirm");
            await status("RESTORED");
            await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
            assert.deepEqual(await read("uiImport.pack()"),backup);
            console.log(JSON.stringify({result:"PASS",evidence:dir,schemaVersion:backup.schemaVersion,compatibility:"restored picture and backup data exactly"}));
            return;
        }
        const paragraphs=process.argv.includes("--word-paragraph");
        const word=process.argv.includes("--word");
        const fixture=paragraphs ? path.resolve(process.argv[4] ?? path.join(__dirname,"../evidence/word-paragraph-final-fixtures/word-paragraph-image.docx")) : word ? path.resolve(process.argv[4] ?? path.join(__dirname,"../evidence/word-rich-layout-fixtures/word-rich.docx")) : path.resolve(__dirname,"../evidence/office-media-full-fixtures/prompt-last.xlsx");
        const bytes=fs.readFileSync(path.resolve(__dirname,"../evidence/office-fixtures/synthetic-picture.png"));
        const rootBefore=await read("uiImport.backup()");
        const empty=await read("uiImport.pack()");
        await click("#practice-empty button");
        if (paragraphs) {
            for (const [name,pattern] of Object.entries({
                 "word-photo-in-choice.docx":/题干/,
                 "word-photo-before-number.docx":/归属|题号/,
                 "word-text-after-photo.docx":/题干末尾/,
                 "word-multilevel-numbering.docx":/编号/,
                 "word-numbering-damaged.docx":/编号/,
                 "word-deleted-paragraph-mark.docx":/修订/,
                 "word-paragraph-and-table.docx":/混排|分别/
            })) {
                await fileInput("#internal-import",path.join(path.dirname(fixture),name));
                await status("INVALID_IMPORT");
                assert.match(await read("document.querySelector('#internal-status').textContent"),pattern,name);
                assert.deepEqual(await read("uiImport.backup()"),rootBefore);
            }
            await fileInput("#internal-import",path.join(path.dirname(fixture),"word-numbering.docx"));
            await status("IMPORT_PREVIEW");
            await read("document.querySelector('#internal-import-review').open=true");
            await click("#internal-import-review-list [data-import-row='0']");
            assert.match(await read("document.querySelector('#internal-import-original').textContent"),/1\. 自动编号题干/);
            await click("#internal-import-cancel");
            await fileInput("#internal-import",path.join(path.dirname(fixture),"word-numbering-disabled.docx"));
            await status("IMPORT_PREVIEW");
            await click("#internal-import-cancel");
            await fileInput("#internal-import",path.join(path.dirname(fixture),"word-no-answer.docx"));
            await status("INVALID_IMPORT");
            assert.match(await read("document.querySelector('#internal-import-issue').textContent"),/缺少明确答案/);
            assert.equal(await read("document.querySelector('#internal-import-confirm').hidden"),true);
            await click("#internal-import-cancel");
        }
        if (word) {
            const negative={
                "word-unsupported-script.docx":/上下标/,
                "word-float.docx":/浮动/,
                "word-fixed-height.docx":/固定行高/,
                "word-fixed-spacing.docx":/固定行距/,
                "word-fixed-default-spacing.docx":/固定行距/,
                "word-following-text.docx":/末尾/,
                "word-double.docx":/一张/,
                "word-external-picture.docx":/外部/,
                "word-missing-picture.docx":/缺少/,
                "word-corrupt-picture.docx":/损坏/,
                "word-fraction.docx":/公式/
            };
            for (const [name,why] of Object.entries(negative)) {
                await fileInput("#internal-import",path.join(path.dirname(fixture),name));
                await status("INVALID_IMPORT");
                assert.match(await read("document.querySelector('#internal-status').textContent"),why,name);
                assert.deepEqual(await read("uiImport.backup()"),rootBefore);
            }
        }
        await fileInput("#internal-import",fixture);
        await status("INVALID_IMPORT");
        await ex("document.querySelector('#internal-import-picture')?.naturalWidth===64");
        assert.match(await read("document.querySelector('#internal-import-location').textContent"),paragraphs?/Word.*第 2 段/:/第 2 行/);
        await read("document.querySelector('#internal-import-workbench').scrollIntoView({block:'center'})");
        await saveImage(word ? "word-picture-review.png" : "excel-picture-review.png");
        assert.deepEqual(await read("uiImport.backup()"),rootBefore);
        await click("#internal-import-confirm-picture");
        await status("IMPORT_PREVIEW");
        await read("(()=>{const field=document.querySelector('#internal-import-prompt');field.value+='（校对）';field.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await click("#internal-import-validate");
        await status("INVALID_IMPORT");
        await click("#internal-import-confirm-picture");
        await status("IMPORT_PREVIEW");
        await read("uiImport.failOnce()");
        await click("#internal-import-confirm");
        await status("DATA_ERROR");
        assert.deepEqual(await read("uiImport.backup()"),rootBefore);
        await click("#internal-import-confirm");
        await status("IMPORTED");
        await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
        await click("#internal-open-exam");
        await ex("document.querySelector('#dlgExam').open");
        await read("document.querySelector('#examCount').value='10'; document.querySelector('#examTotalLimit').value='0'");
        await click("#dlgExam [data-action='exam-start']");
        await ex("document.querySelector('#examRoot .internal-question-picture')?.naturalWidth===64");
        await click("#examBar [data-action='exam-submit']");
        await ex("document.querySelector('#examConfirm').open");
        await click("#exam-confirm-submit");
        await ex("document.querySelector('.exam-score')");
        await click("#examBar [data-action='exam-exit']");
        const backup=await read("uiImport.pack()");
        assert.equal(backup.schemaVersion,paragraphs ? 7 : 6);
        assert.equal(backup.data.media.length,1);
        assert.deepEqual(Buffer.from(backup.data.media[0].content,"base64"),bytes);
        assert.equal(backup.data.learning.catalog.questions[0].picture.id,backup.data.media[0].id);
        assert.equal(backup.data.learning.catalog.questions[1].picture,undefined);
        assert.match(backup.data.learning.catalog.questions[0].origin.location,paragraphs?/Word.*第 2 段.*第 9 段/:word?/Word.*D2/:/G2/);
        if (word) assert.match(backup.data.learning.catalog.questions[0].prompt,/x² \+ H₂Oy³/);
        if (paragraphs) {
            assert.match(backup.data.learning.catalog.questions[0].prompt,/x²/);
            assert.equal(backup.data.learning.catalog.questions[0].picture.paragraph,3);
            assert.equal(backup.data.learning.catalog.questions[0].source,"段落题库样本");
            assert.equal(backup.data.learning.catalog.questions[1].answer,true);
        }
        const frozen=backup.data.learning.ledger.exams[0].rows.find(row=>row.question.picture);
        assert.equal(frozen.question.picture.id,backup.data.media[0].id);
        await reload();
        await ex("document.querySelector('#practice-picture')?.naturalWidth===64");
        assert.deepEqual(await read("uiImport.pack()"),backup);
        await click("#original-bottom [data-open-study]");
        const bad=structuredClone(backup);
        bad.data.media=[];
        const rehashed=await read(`(async()=>{const data=${JSON.stringify(bad.data)};return {...${JSON.stringify(bad)},digest:await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(data))).then(b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join(""))};})()`);
        const broken=path.join(dir,"broken.json");
        fs.writeFileSync(broken,JSON.stringify(rehashed));
        await fileInput("#internal-restore",broken);
        await status("INVALID_BACKUP");
        assert.deepEqual(await read("uiImport.pack()"),backup);
        const old=path.join(dir,"empty.json");
        fs.writeFileSync(old,JSON.stringify(empty));
        await fileInput("#internal-restore",old);
        await status("RESTORE_PREVIEW");
        await click("#internal-restore-confirm");
        await status("RESTORED");
        assert.deepEqual(await read("uiImport.pack()"),empty);
        await click("#original-bottom [data-open-study]");
        const saved=path.join(dir,"valid.json");
        fs.writeFileSync(saved,JSON.stringify(backup));
        await fileInput("#internal-restore",saved);
        await status("RESTORE_PREVIEW");
        await click("#internal-restore-confirm");
        await status("RESTORED");
        assert.deepEqual(await read("uiImport.pack()"),backup);
        await click("#internal-open-exam");
        await ex("document.querySelector('#exam-history button')");
        await click("#exam-history button");
        await ex("document.querySelector('#examRoot .internal-question-picture')?.naturalWidth===64");
        console.log(JSON.stringify({result:"PASS",evidence:dir,media:"audited, atomic, persisted, recovered from empty root",paper:"frozen exam retains original picture",format:paragraphs ? "DOCX free paragraphs" : word ? "DOCX: inline PNG, numeric scripts and OMML" : "XLSX: PNG",invalidReference:"blocked"}));
    } finally { ws.close(); }
}
run().catch(error=>{
    fs.writeFileSync(path.join(dir,"failure.json"),JSON.stringify({error:error.stack}));
    console.error(error.stack);process.exitCode=1;
}).finally(()=>browser.kill());
