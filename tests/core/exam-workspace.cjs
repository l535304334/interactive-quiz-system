"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const {spawn}=require("node:child_process");
const {setTimeout:delay}=require("node:timers/promises");
const artifact=path.resolve(process.argv[2]);
const dir=fs.mkdtempSync(path.resolve(__dirname,"../evidence/ui-"));
const sample=path.resolve(__dirname,"../evidence/flow-F8mTwS/synthetic-sample.json");
const edge="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const userData=path.join(dir,"browser");
const file=path.join(dir,"practice-preview.html");
const injection="\naddEventListener(\"load\",async () => {\n    try {\n      let authority, api;\n      const start = async () => {\n        authority = {};\n        api = await connectInternalWorkspace(authority,()=>{});\n        startPracticeSession(authority,internalWorkspace,internalSession);\n      };\n      await start();\n      const file = data => new File([serial(data)],\"test-backup.json\");\n      globalThis.uiTest = {\n        backup:()=>api.practice(internalSession).backup(),\n        rejectNextSaves(count){\n          const check=internalBackupData;\n          internalBackupData=function(...args){\n            if(count > 0){count--; storageError(\"INTERNAL_SAMPLE_LIMIT\");}\n            return check(...args);\n          };\n        },\n        oversizedArchiveCode(){\n          try { internalBackupData(newInternalLearning(),[{padding:\"x\".repeat(262144)}]); }\n          catch(error){ return error.message; }\n          return \"ACCEPTED\";\n        },\n        loseExamReadback(){\n          const get=IDBObjectStore.prototype.get;\n          const add=IDBObjectStore.prototype.add;\n          let published;\n          IDBObjectStore.prototype.add=function(value,key){\n            if (this.name===\"receipts\" && value?.learning?.examCommand) published=value.commandId;\n            return add.call(this,value,key);\n          };\n          IDBObjectStore.prototype.get=function(key){\n            if (published && this.name===\"receipts\" && this.transaction.mode===\"readonly\" &&\n                Array.isArray(key) && key[1]===published) throw new DOMException(\"Synthetic exam result read failure\",\"UnknownError\");\n            return get.call(this,key);\n          };\n        },\n        async concurrentRevision(){const p=api.practice(internalSession); const data=await p.view(); const s=data.sources.find(r=>r.original===\"考试合成题源\"); const q=data.questions.find(r=>r.sourceId===s.id); const preview=await p.previewBank({source:s.original,questions:[{...q,prompt:q.prompt+\"（新修订）\"}]},s.id); await p.importBank(preview);},\n        async pack(){\n          const data = await this.backup();\n          return {schemaVersion:data.learning.ledger.exams.length ? 3 : (data.learning.catalog.version ?? 1),kind:\"tiku-internal-learning\",data,digest:await internalHash(serial(data))};\n        },\n        async validate(data){await readInternalBackup(file(data)); return true;},\n        async replaceWith(data){\n          const practice=api.practice(internalSession);\n          await practice.applyRestore(await practice.prepareRestore(await readInternalBackup(file(data))));\n          await start();\n        }\n      };\n    } catch (error) {document.body.dataset.testError=error.message;}\n},{once:true});\n";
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
        await click("#practice-empty button");
        assert.equal(await read("document.querySelector('#internal-bank-tools').open"),true);
        await fileInput("#internal-import",sample);
        await wait(()=>read("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled"),"Import preview unavailable");
        await click("#internal-import-confirm");
        await wait(()=>read("document.querySelector('#practice-picker').options.length === 2"),"Bank was not saved").catch(async error=>{throw Error(error.message + ": " + await read("JSON.stringify({status:document.querySelector('#internal-status').textContent,state:document.querySelector('[data-practice-status]').textContent,source:document.querySelector('#practice-source-filter').value})"));});
        assert.equal(await read("document.querySelector('[data-practice-question]').textContent"),"1 + 1 等于几？");
        assert.equal(await read("document.querySelector('#practice-position').textContent"),"第 1 / 2 题");
        await read("document.querySelector('#practice-next').focus()");
        await click("#practice-next");
        assert.equal(await read("document.querySelector('[data-practice-question]').textContent"),"2 + 2 等于几？");
        assert.equal(await read("document.querySelector('#practice-next').getAttribute('aria-disabled')"),"true");
        assert.equal(await read("document.activeElement.id"),"practice-next");
        assert.equal(await read("getComputedStyle(document.querySelector('[data-practice-feedback]')).display"),"block");
        await click("fieldset input[value='A']");
        await click("[data-practice=submit]");
        await wait(()=>read("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'"),"Answer was not saved");
        assert.equal(await read("document.querySelector('[data-practice-feedback]').dataset.result"),"incorrect");
        assert.equal(await read("document.querySelector('fieldset input[value=A]').parentElement.dataset.answerResult"),"incorrect");
        await click("#internal-favorite");
        await wait(()=>read("document.querySelector('#internal-favorite').getAttribute('aria-pressed') === 'true'"),"Favorite was not saved");
        await click("#practice-prev");
        await click("fieldset input[value='A']");
        await click("[data-practice=submit]");
        await wait(()=>read("document.querySelector('[data-practice-feedback]').dataset.result === 'correct'"),"Correct feedback was not rendered");
        assert.equal(await read("document.querySelector('[data-metric=objective]').textContent"),"1/2");
        assert.equal(await read("document.querySelector('[data-metric=favorites]').textContent"),"1");
        const expect=async expression=>wait(()=>read(expression),expression);
        const get=expression=>read(expression);
        async function upload(name, source, questions) {
            const filename=path.join(dir,name);
            fs.writeFileSync(filename,JSON.stringify({source,questions}));
            await expect("!document.querySelector('#internal-import').disabled");
            await fileInput("#internal-import",filename);
            await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
            return get("document.querySelector('#internal-status').textContent");
        }
        const originBank=JSON.parse(fs.readFileSync(sample,"utf8"));
        const other={...originBank.questions[0],prompt:"乙来源的同编号题",options:["甲","乙"]};
        const edited={...originBank.questions[1],prompt:"修订后的第二题",answer:"A"};
        if(process.argv.includes("--exam")) {
            const fresh=await upload("exam-bank.json","考试合成题源",Array.from({length:21},(_,i)=>({
                id:"exam-"+(i+1),prompt:"合成考试第 "+(i+1)+" 题",options:["正确","错误"],answer:"A"
            })));
            assert.match(fresh,/新增 21/);
            await click("#internal-import-confirm");
            await expect("document.querySelector('#practice-picker').options.length === 23 && !document.querySelector('#internal-import').disabled");
            assert.ok(await get("!!document.querySelector('#internal-open-exam')"),"Original exam entrance is not connected");
            async function enter(minutes = 0) {
                await expect("!document.querySelector('#internal-open-exam').disabled");
                await click("#internal-open-exam");
                await expect("document.querySelector('#dlgExam').open");
                await get("document.querySelector('#examSource').value=[...document.querySelector('#examSource').options].find(o=>o.textContent==='考试合成题源').value;document.querySelector('#examCount').value='30';document.querySelector('#examTotalLimit').value="+minutes);
                await click("#dlgExam [data-action='exam-start']");
                await expect("!document.querySelector('#examPane').hidden");
            }
            await enter();
            assert.equal(await get("document.querySelectorAll('#examRoot .exam-card').length"),20);
            const pick=(index,letter)=>click("#examCard"+index+" [data-value='"+letter+"']");
            await pick(0,"A");
            await pick(1,"B");
            await click("#examRoot [data-action='exam-page'][data-value='1']");
            assert.equal(await get("document.querySelectorAll('#examRoot .exam-card').length"),1);
            await click("#examRoot [data-action='exam-page'][data-value='0']");
            assert.equal(await get("document.querySelector('#examCard0 [data-value=A]').getAttribute('aria-pressed')"),"true");
            assert.equal(await get("uiTest.backup().then(data=>data.learning.ledger.events.length)"),2);
            await click("#examBar [data-action='exam-submit']");
            await expect("document.querySelector('#examConfirm').open");
            await click("#exam-confirm-cancel");
            assert.equal(await get("uiTest.backup().then(data=>data.learning.ledger.exams.length)"),0);
            await click("#examBar [data-action='exam-submit']");
            await click("#exam-confirm-submit");
            await expect("document.querySelector('.exam-score')?.textContent.includes('1 / 21')");
            let pack=await get("uiTest.pack()");
            assert.equal(pack.schemaVersion,3);
            assert.equal(pack.data.learning.ledger.exams.length,1);
            assert.equal(pack.data.learning.ledger.events.length,4);
            assert.equal(pack.data.learning.ledger.exams[0].unanswered,19);
            assert.equal(pack.data.receipts.length,3);
            assert.equal(await get("uiTest.validate("+JSON.stringify(pack)+")"),true);
            await saveImage("exam-desktop.png");
            await size(390,844,true);
            assert.equal(await widthCheck(),true);
            await saveImage("exam-mobile.png");
            await size(1120,790);
            await click("#examBar [data-action='exam-exit']");
            await get("uiTest.replaceWith("+JSON.stringify(pack)+")");
            await send("Page.reload");
            await expect("document.querySelector('[data-practice-status]').dataset.state === 'READY'");
            await click("#internal-open-exam");
            await expect("document.querySelector('#exam-history button')");
            await click("#exam-history button");
            await expect("document.querySelector('.exam-score')?.textContent.includes('1 / 21')");
            await click("#examBar [data-action='exam-exit']");
            await enter();
            await pick(0,"A");
            await get("uiTest.concurrentRevision()");
            await click("#examBar [data-action='exam-submit']");
            await click("#exam-confirm-submit");
            await expect("document.querySelector('#exam-live').textContent.includes('保留')");
            assert.equal(await get("document.querySelector('#examCard0 [data-value=A]').getAttribute('aria-pressed')"),"true");
            assert.equal(await get("uiTest.backup().then(data=>data.learning.ledger.exams.length)"),1);
            await click("#examBar [data-action='exam-exit']");
            await click("#exam-confirm-submit");
            await enter(1);
            await expect("document.querySelector('#examCountdown').textContent.includes('1:00')");
            assert.equal(await get("uiTest.oversizedArchiveCode()"),"INTERNAL_SAMPLE_LIMIT");
            await get("uiTest.rejectNextSaves(2)");
            await click("#examBar [data-action='exam-submit']");
            await click("#exam-confirm-submit");
            await expect("document.querySelector('#exam-live').textContent.includes('容量') && !document.querySelector('#examCard0 [data-value=A]').disabled");
            await get("Object.defineProperty(performance,'now',{value:()=>Number.MAX_SAFE_INTEGER})");
            await expect("document.querySelector('#exam-live').textContent.includes('已到时') && document.querySelector('#examCard0 [data-value=A]').disabled && !document.querySelector('#examBar [data-action=exam-submit]').disabled");
            await click("#examBar [data-action='exam-submit']");
            await click("#exam-confirm-submit");
            await expect("document.querySelector('.exam-score')?.textContent.includes('0 / 21')");
            const timed=await get("uiTest.backup()");
            assert.equal(timed.learning.ledger.exams.length,2);
            assert.equal(timed.learning.ledger.exams.at(-1).unanswered,21);
            assert.equal(timed.learning.ledger.events.length,4);
            await click("#examBar [data-action='exam-exit']");
            await enter();
            await pick(0,"A");
            await get("uiTest.loseExamReadback()");
            await click("#examBar [data-action='exam-submit']");
            await click("#exam-confirm-submit");
            await expect("document.querySelector('#examBar [data-action=exam-submit]').textContent==='核实交卷' && !document.querySelector('#examBar [data-action=exam-submit]').disabled && document.querySelector('#exam-live').textContent.includes('交卷结果待核对')");
            assert.equal(await get("document.querySelector('#examCard0 [data-value=A]').disabled"),true);
            await send("Page.reload");
            await expect("document.querySelector('[data-practice-status]').dataset.state === 'READY'");
            pack=await get("uiTest.pack()");
            assert.equal(pack.data.learning.ledger.exams.length,3);
            assert.equal(pack.data.learning.ledger.events.length,5);
            assert.equal(pack.data.learning.ledger.exams.at(-1).unanswered,20);
            assert.equal(await get("uiTest.validate("+JSON.stringify(pack)+")"),true);
            fs.writeFileSync(path.join(dir,"verified-exam-backup-v3.json"),JSON.stringify(pack));
            console.log(JSON.stringify({result:"PASS",evidence:dir,grade:"1/21",unanswered:19,newEvents:2,pages:2,restore:"PASS",conflictDraft:"preserved",timeout:"0/21",expiredDraft:"locked",oversizedArchive:"rejected",coldReceipt:"one commit"}));
            return;
        }
        if(process.argv.includes("--alias")) {
            await read("document.querySelector('#internal-bank-tools').open=true");
            async function set(selector,value) {
                await read("((x,v)=>{x.value=v;x.dispatchEvent(new Event('change',{bubbles:true}));x.dispatchEvent(new Event('input',{bubbles:true}));})(document.querySelector("+JSON.stringify(selector)+"),"+JSON.stringify(value)+")");
            }
            const bankId=await get("[...document.querySelector('#internal-source-edit').options].find(o=>o.textContent==='数学练习').value");
            await set("#internal-source-edit",bankId);
            await set("#internal-source-name","另一个题源");
            await click("#internal-source-rename");
            await expect("document.querySelector('#internal-status').dataset.code==='SOURCE_RENAMED' && !document.querySelector('#internal-import').disabled");
            const newBank=path.join(dir,"alias-collision.json");
            fs.writeFileSync(newBank,JSON.stringify({source:"另一个题源",questions:[other]}));
            await fileInput("#internal-import",newBank);
            await expect("['INVALID_IMPORT','IMPORT_PREVIEW'].includes(document.querySelector('#internal-status').dataset.code)");
            assert.equal(await get("document.querySelector('#internal-status').dataset.code"),"INVALID_IMPORT","Alias-only collision would revise a separate source");
            assert.match(await get("document.querySelector('#internal-status').textContent"),/选择目标题源/);
            await expect("!document.querySelector('#internal-import-target').disabled");
            await set("#internal-import-target","#new");
            await fileInput("#internal-import",newBank);
            await expect("document.querySelector('#internal-status').dataset.code==='IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
            await click("#internal-import-confirm");
            await expect("document.querySelector('#internal-status').dataset.code==='IMPORTED' && !document.querySelector('#internal-import').disabled");
            assert.equal(await get("document.querySelector('[data-metric=total]').textContent"),"3");
            assert.equal(await get("document.querySelector('[data-metric=objective]').textContent"),"1/2");
            assert.equal(await get("uiTest.backup().then(x=>x.learning.catalog.questions.find(q=>q.prompt==='乙来源的同编号题').sourceId === "+JSON.stringify(bankId)+")"),false);
            await set("#internal-import-target","");
            await upload("stale-preview.json","一个未导入的来源",[{...other,id:"stale"}]);
            await click("fieldset input[value='A']");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED' && !document.querySelector('#internal-import-confirm').disabled");
            await click("#internal-import-confirm");
            await expect("document.querySelector('#internal-status').dataset.code==='DATA_ERROR'");
            assert.match(await get("document.querySelector('#internal-status').textContent"),/重新预览/);
            assert.equal(await get("document.querySelector('[data-metric=total]').textContent"),"3");
            console.log(JSON.stringify({result:"PASS",evidence:dir,aliasIsolation:"PASS",staleConfirmation:"rejected"}));
            return;
        }
        if(process.argv.includes("--wrong-clear")) {
            async function submitAnswer(id) {
                await click("fieldset input[value='"+id+"']");
                await click("[data-practice=submit]");
                await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
            }
            await click("#practice-filter-wrong");
            await submitAnswer("B");
            assert.equal(await get("document.querySelector('#practice-no-results').hidden"),false);
            assert.match(await get("document.querySelector('#practice-result-notice')?.textContent") ?? "",/移出错题/);
            await click("#practice-clear-filters");
            await submitAnswer("B");
            await click("#practice-next");
            await submitAnswer("A");
            await click("#practice-filter-wrong");
            await submitAnswer("B");
            assert.equal(await get("document.querySelector('[data-practice-question]').textContent"),originBank.questions[0].prompt);
            assert.equal(await get("document.querySelector('[data-practice-feedback]').textContent"),"");
            assert.match(await get("document.querySelector('#practice-result-notice').textContent"),/移出错题/);
            console.log(JSON.stringify({result:"PASS",evidence:dir,lastWrongFeedback:"PASS",otherWrongUnaffected:"PASS"}));
            return;
        }
        if(process.argv.includes("--types")) {
            await read("document.querySelector('#internal-bank-tools').open=true");
            const rows=[
                {id:"many",type:"multiple",prompt:"选择所有大于 0 的数",options:["1","0","2"],answer:["C","A"]},
                {id:"judge",type:"judgment",prompt:"判断：圆形没有直边。",answer:true},
                {id:"self",type:"self",prompt:"请自评：能否解释质数？",answer:null}
            ];
            const filename=path.join(dir,"mixed-bank.json");
            fs.writeFileSync(filename,JSON.stringify({source:"综合练习",questions:rows}));
            await fileInput("#internal-import",filename);
            await wait(()=>read("['IMPORT_PREVIEW','INVALID_IMPORT'].includes(document.querySelector('#internal-status').dataset.code)"),"Mixed JSON did not finish validation");
            assert.equal(await get("document.querySelector('#internal-status').dataset.code"),"IMPORT_PREVIEW","Mixed bank was rejected");
            await expect("!document.querySelector('#internal-import-confirm').disabled");
            await click("#internal-import-confirm");
            await expect("document.querySelector('#practice-picker').options.length === 5 && !document.querySelector('#practice-picker').disabled");
            const sourceKey=await get("[...document.querySelector('#practice-source-filter').options].find(o=>o.textContent==='综合练习').value");
            await read("((s,k)=>{s.value=k;s.dispatchEvent(new Event('change',{bubbles:true}));})(document.querySelector('#practice-source-filter'),"+JSON.stringify(sourceKey)+")");
            assert.equal(await get("document.querySelector('#practice-picker').options.length"),3);
            assert.equal(await get("document.querySelector('fieldset input').type"),"checkbox");
            await click("fieldset input[value='A']");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED' && document.querySelector('[data-practice-feedback]').dataset.result==='incorrect'");
            await click("fieldset input[value='A']");
            await click("fieldset input[value='C']");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED' && document.querySelector('[data-practice-feedback]').dataset.result==='correct'");
            await click("#practice-next");
            await click("fieldset input[value='true']");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED' && document.querySelector('[data-practice-feedback]').dataset.result==='correct'");
            await click("#practice-next");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='FAILED'");
            assert.equal(await get("uiTest.backup().then(x=>x.learning.ledger.events.length)"),5);
            for(const [choice,status] of [["unknown","不会"],["uncertain","模糊"],["mastered","掌握"]]) {
                await click("fieldset input[value='"+choice+"']");
                await click("[data-practice=submit]");
                await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED' && document.querySelector('[data-practice-feedback]').textContent.endsWith("+JSON.stringify(status)+")");
            }
            assert.equal(await get("document.querySelector('[data-metric=objective]').textContent"),"3/5");
            assert.match(await get("document.querySelector('#practice-self-total').textContent"),/1\/1/);
            const pack=await get("uiTest.pack()");
            fs.writeFileSync(path.join(dir,"verified-backup-v2.json"),JSON.stringify(pack));
            assert.equal(pack.schemaVersion,2);
            assert.equal(await get("uiTest.validate("+JSON.stringify(pack)+")"),true);
            await get("uiTest.replaceWith("+JSON.stringify(pack)+")");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='READY'");
            assert.equal(await get("document.querySelector('[data-metric=objective]').textContent"),"3/5");
            assert.match(await get("document.querySelector('#practice-self-total').textContent"),/1\/1/);
            const invalid=path.join(dir,"invalid-mixed-bank.json");
            fs.writeFileSync(invalid,JSON.stringify({source:"非法",questions:[{id:"bad",type:"judgment",prompt:"含混答案",answer:"对"}]}));
            await fileInput("#internal-import",invalid);
            await expect("document.querySelector('#internal-status').dataset.code==='INVALID_IMPORT'");
            assert.equal(await get("document.querySelector('#practice-picker').options.length"),5);
            console.log(JSON.stringify({result:"PASS",evidence:dir,objective:"3/5",self:"1/1",invalidJudgment:"rejected",restore:"PASS"}));
            return;
        }
        if(process.argv.includes("--sources")) {
            assert.ok(await read("document.querySelector('#practice-source-filter')"),"Missing working source filter");
            await read("document.querySelector('#internal-bank-tools').open=true");
            let preview=await upload("second-bank.json","乙来源",[other]);
            assert.match(preview,/新增 1/);
            await click("#internal-import-confirm");
            await expect("document.querySelector('#practice-picker').options.length === 3");
            preview=await upload("duplicate.json","乙来源",[other]);
            assert.match(preview,/重复 1/);
            await click("#internal-import-confirm");
            await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");
            assert.equal(await get("document.querySelector('#practice-picker').options.length"),3);

            const secondKey=await get("[...document.querySelector('#practice-source-filter').options].find(o=>o.textContent==='乙来源').value");
            async function set(domSelector,value) {
                await read("((x,v)=>{x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));})(document.querySelector("+JSON.stringify(domSelector)+"),"+JSON.stringify(value)+")");
            }
            await set("#practice-source-filter",secondKey);
            assert.equal(await get("document.querySelector('[data-practice-question]').textContent"),other.prompt);
            assert.equal(await get("document.querySelector('#internal-favorite').getAttribute('aria-pressed')"),"false");
            await click("#practice-filter-wrong");
            assert.equal(await get("document.querySelector('#practice-no-results').hidden"),false);
            await set("#practice-source-filter","");
            assert.equal(await get("document.querySelector('[data-practice-question]').textContent"),originBank.questions[1].prompt);
            await click("#practice-filter-favorite");
            assert.equal(await get("document.querySelector('#practice-picker').options.length"),1);
            await set("#practice-search","并不存在的题");
            assert.equal(await get("document.querySelector('#practice-no-results').hidden"),false);
            await click("#practice-clear-filters");

            const bankSourceId=await get("[...document.querySelector('#practice-source-filter').options].find(o=>o.textContent==='数学练习').value");
            await set("#internal-source-edit",bankSourceId);
            await set("#internal-source-name","数学 · 改名");
            await click("#internal-source-rename");
            await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_RENAMED' && !document.querySelector('#internal-import').disabled");
            assert.equal(await get("[...document.querySelector('#practice-source-filter').options].find(o=>o.textContent==='数学 · 改名').value"),bankSourceId);
            preview=await upload("updated.json",originBank.source,[edited]);
            assert.match(preview,/新修订 1/);
            await click("#internal-import-confirm");
            await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");
            assert.equal(await get("document.querySelector('[data-metric=objective]').textContent"),"1/1");
            assert.equal(await get("document.querySelector('[data-metric=wrong]').textContent"),"0");
            assert.equal(await get("document.querySelector('[data-metric=favorites]').textContent"),"0");
            assert.match(await get("document.querySelector('#practice-history-total').textContent"),/1\/2/);
            const data=await get("uiTest.backup()");
            assert.equal(data.learning.catalog.retiredQuestions.length,1);
            assert.equal(data.learning.ledger.events.length,2);
            assert.equal(data.learning.catalog.retiredQuestions[0].prompt,originBank.questions[1].prompt);
            assert.equal(data.learning.catalog.questions.find(q=>q.prompt==="修订后的第二题").sourceId,bankSourceId);
            const pack=await get("uiTest.pack()");
            fs.writeFileSync(path.join(dir,"verified-backup-v2.json"),JSON.stringify(pack));
            assert.equal(pack.schemaVersion,2);
            const badVersion={...pack,schemaVersion:99};
            assert.equal(await get("uiTest.validate("+JSON.stringify(badVersion)+")").catch(()=>false),false);
            assert.equal(await get("uiTest.validate("+JSON.stringify(pack)+")"),true);
            await get("uiTest.replaceWith("+JSON.stringify(pack)+")");
            await expect("document.querySelector('[data-practice-status]').dataset.state === 'READY'");
            assert.equal(await get("document.querySelector('[data-metric=objective]').textContent"),"1/1");
            assert.match(await get("document.querySelector('#practice-history-total').textContent"),/1\/2/);
            await send("Page.reload");
            await expect("document.querySelector('[data-practice-status]').dataset.state === 'READY'");
            assert.equal(await get("[...document.querySelector('#practice-source-filter').options].find(o=>o.textContent==='数学 · 改名').value"),bankSourceId);
            assert.equal(await get("document.querySelector('[data-metric=total]').textContent"),"3");
            console.log(JSON.stringify({result:"PASS",evidence:dir,sources:2,activeQuestions:3,current:"1/1",history:"1/2",retired:1,restore:"PASS",reload:"PASS"}));
            return;
        }

        await read("document.querySelector('#internal-bank-tools').open=false; window.scrollTo(0,0)");
        await saveImage("desktop.png");
        await size(390,844,true);
        assert.equal(await widthCheck(),true);
        await saveImage("mobile.png");
        await size(320,660,true);
        assert.equal(await widthCheck(),true);
        await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"dark"}]});
        assert.equal(await read("getComputedStyle(document.body).backgroundColor"),"rgb(20, 22, 28)");
        await saveImage("mobile-dark.png");
        console.log(JSON.stringify({result:"PASS",evidence:dir,viewports:[1120,390,320],checks:"empty, import, progress, next/previous, answers, favorite, fit, dark"}));
    } finally { ws.close(); }
}
run().catch(error=>{
    fs.writeFileSync(path.join(dir,"failure.json"),JSON.stringify({error:error.stack}));
    console.error(error.stack);process.exitCode=1;
}).finally(()=>browser.kill());
