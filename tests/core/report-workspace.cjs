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
const injection = "\naddEventListener('load',async()=>{try {const authority={};await connectInternalWorkspace(authority,()=>{});startPracticeSession(authority,internalWorkspace,internalSession);}catch(error){document.body.dataset.testError=error.message;}},{once:true});\n";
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

        await click("#internal-open-report");
        const expect=expression=>wait(()=>read(expression),expression);
        const report=()=>expect("document.querySelector('#dlgReport').open");
        const fields=()=>read("Object.fromEntries([...document.querySelectorAll('[data-report-metric]')].map(n=>[n.dataset.reportMetric,n.textContent]))");
        const close=()=>click("#dlgReport [data-action='close-dialog']");
        await report();
        assert.deepEqual(await fields(),{objective:"—",self:"—",completion:"—",history:"—",wrong:"0",favorites:"0"});
        await close();
        await click("#practice-empty button");
        async function install(source,questions,total){
            const target=path.join(dir,"report-bank-"+total+".json");
            fs.writeFileSync(target,JSON.stringify({source,questions}));
            await expect("!document.querySelector('#internal-import').disabled");
            await fileInput("#internal-import",target);
            await expect("document.querySelector('#internal-status').dataset.code==='IMPORT_PREVIEW'");
            await click("#internal-import-confirm");
            await expect("document.querySelector('#practice-picker').options.length==="+total+" && !document.querySelector('#internal-import').disabled");
        }
        const single={id:"pc-single",prompt:"PC 单选",options:["对","错"],answer:"A"};
        const multiple={type:"multiple",id:"pc-multi",prompt:"PC 多选",options:["甲","乙","丙"],answer:["A","B"]};
        const self={type:"self",id:"pc-self",prompt:"PC 自评",answer:null};
        const judgment={type:"judgment",id:"pc-judge",prompt:"PC 判断",answer:true};
        await install("报告甲",[single,judgment],2);
        await install("报告乙",[multiple,self],4);
        async function pickQuestion(prompt) {
            const encoded=JSON.stringify(prompt);
            await read("(()=>{const s=document.querySelector('#practice-picker'); s.value=[...s.options].find(o=>o.textContent==="+encoded+").value; s.dispatchEvent(new Event('change'));})()");
        }
        async function answer(prompt,value){
            await pickQuestion(prompt);
            await click("[name=practice-answer][value='"+value+"']");
            await click("[data-practice=submit]");
            await expect("document.querySelector('[data-practice-status]').dataset.state==='SAVED'");
        }
        await answer(single.prompt,"A");
        await answer(multiple.prompt,"A");
        await answer(self.prompt,"mastered");
        await click("#internal-open-exam");
        await expect("document.querySelector('#dlgExam').open");
        await read("document.querySelector('#examSource').value=[...document.querySelector('#examSource').options].find(o=>o.textContent==='报告甲').value");
        await click("#dlgExam [data-action=exam-start]");
        await expect("!document.querySelector('#examPane').hidden");
        const judgmentIndex=await read("[...document.querySelectorAll('.exam-card')].find(card=>card.textContent.includes('PC 判断')).id");
        await click("#"+judgmentIndex+" [data-value=true]");
        await click("#examBar [data-action=exam-submit]");
        await click("#exam-confirm-submit");
        await expect("document.querySelector('.exam-score')?.textContent.includes('1 / 2')");
        await click("#examBar [data-action=exam-exit]");
        await expect("!document.querySelector('#internal-open-report').disabled");
        await click("#internal-open-report");
        await report();
        assert.deepEqual(await fields(),{objective:"2/3",self:"1/1",completion:"4/4",history:"2/3",wrong:"1",favorites:"0"});
        assert.equal(await read("document.querySelector('[data-report-grade]').textContent"),"1/2");
        assert.deepEqual(await read("[...document.querySelectorAll('#report-source-data tbody tr')].map(r=>[...r.cells].map(c=>c.textContent))"),[["报告甲","2/2","2/2","0"],["报告乙","2/2","0/1","1"]]);
        assert.deepEqual(await read("[...document.querySelector('#report-daily-data tbody tr').cells].slice(1).map(c=>c.textContent)"),["4","2/3","1"]);
        assert.equal(await read("Object.values(Chart.instances).length"),4);
        await saveImage("report-desktop.png");
        await size(390,844,true);
        await expect("document.querySelector('#dlgReport').scrollWidth <= document.querySelector('#dlgReport').clientWidth");
        await expect("[...document.querySelectorAll('#dlgReport canvas')].every(c=>c.getBoundingClientRect().width<=c.parentElement.clientWidth+1)");
        await saveImage("report-mobile.png");
        await size(1120,790);
        await click("#report-wrong-list button");
        assert.equal(await read("document.querySelector('[data-practice-question]').textContent"),multiple.prompt);
        await answer(self.prompt,"unknown");
        await click("#internal-open-report");
        await report();
        assert.equal((await fields()).self,"0/1");
        await close();
        await click("[data-practice=undo]");
        await expect("document.querySelector('[data-practice-feedback]').textContent.includes('撤销')");
        await click("#internal-open-report");
        await report();
        assert.equal((await fields()).self,"1/1");
        await close();
        await read("document.querySelector('#internal-bank-tools').open=true");
        await install("报告甲",[{...single,prompt:"PC 单选 修订"}],4);
        await click("#internal-open-report");
        await report();
        assert.deepEqual(await fields(),{objective:"1/2",self:"1/1",completion:"3/4",history:"2/3",wrong:"1",favorites:"0"});
        assert.equal(await read("document.querySelector('[data-report-grade]').textContent"),"1/2");
        const final=await fields();
        await send("Page.reload");
        await expect("!document.querySelector('#internal-open-report')?.disabled");
        await click("#internal-open-report");
        await report();
        assert.deepEqual(await fields(),final);
        assert.equal(await read("document.querySelector('[data-report-grade]').textContent"),"1/2");
        await close();
        await read("window.originalChart=window.Chart; window.Chart=new Proxy(window.Chart,{construct(){throw Error('synthetic chart failure');}})");
        await click("#internal-open-report");
        await report();
        assert.deepEqual(await fields(),final);
        assert.equal(await read("document.querySelectorAll('#dlgReport .report-chart .report-empty').length"),4);
        assert.equal(await read("document.querySelector('[data-report-grade]').textContent"),"1/2");
        await close();
        await read("window.Chart=window.originalChart; document.querySelector('#internal-bank-tools').open=true");
        await read("(()=>{const s=document.querySelector('#internal-source-edit');s.value=[...s.options].find(o=>o.textContent==='报告乙').value;s.dispatchEvent(new Event('change',{bubbles:true}));const n=document.querySelector('#internal-source-name');n.value='报告甲';n.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await click("#internal-source-rename");
        await expect("document.querySelector('#internal-status').dataset.code==='SOURCE_RENAMED' && !document.querySelector('#internal-open-report').disabled");
        await click("#internal-open-report");
        await report();
        assert.deepEqual(await read("[...document.querySelectorAll('#report-source-data tbody tr')].map(r=>r.cells[0].textContent).sort()"),["报告甲 · 1","报告甲 · 2"]);
        console.log(JSON.stringify({result:"PASS",evidence:dir,pc01:{objective:"2/3",self:"1/1",completion:"4/4",exam:"1/2"},afterRevision:final,rollback:"PASS",reload:"PASS",charts:4,chartFallback:"PASS",sameName:"distinguished"}));
    } finally { ws.close(); }
}
run().catch(error=>{
    fs.writeFileSync(path.join(dir,"failure.json"),JSON.stringify({error:error.stack}));
    console.error(error.stack);process.exitCode=1;
}).finally(()=>browser.kill());
