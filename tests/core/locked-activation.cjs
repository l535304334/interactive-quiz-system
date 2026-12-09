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
const injection = "\nglobalThis.lockedTest=Object.freeze({\n    holdCheck() {\n        const read=readInternalBackupPacket;\n        readInternalBackupPacket=async (...args)=>{\n            readInternalBackupPacket=read;\n            await new Promise(resolve=>globalThis.releaseCheck=resolve);\n            return read(...args);\n        };\n    },\n    invalidateCheck() { windowsAttempt++; },\n    holdLicense() {\n        const read=fileBytes;\n        fileBytes=(...args)=>{\n            fileBytes=read;\n            return new Promise((resolve,reject)=>{globalThis.releaseLicense=()=>reject(new Error(\"simulated read failure\"));});\n        };\n    },\n    startLicenseRead() { return dispatch(\"activate\",{file:new File([\"{}\"],\"inert-license.json\")}); },\n    async layerChecks() {\n        const restore=await dispatch(\"restore\",{file:new File([\"{}\"],\"inert.json\")});\n        const read=(await readWorkspace({},internalWorkspace)).code;\n        const practice=startPracticeSession({},internalWorkspace,internalSession).state;\n        return [restore,read,practice];\n    }\n});\n";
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
    const port=await wait(()=>{
        try { return fs.readFileSync(portFile,"utf8").split(/\r?\n/)[0]; }
        catch(error) { if (!["ENOENT","EBUSY"].includes(error.code)) throw error; }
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
            await send("DOM.setFileInputFiles",{nodeId,files:filename});
        };
        const size=(width,height,mobile=false)=>send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
        const saveImage=async name=>fs.writeFileSync(path.join(dir,name),Buffer.from((await send("Page.captureScreenshot",{format:"png"})).data,"base64"));
        const expect=expression=>wait(()=>read(expression),expression);
        await size(1120,790);
        await send("Page.enable");
        await send("Page.addScriptToEvaluateOnNewDocument",{source:`
            globalThis.guardedCalls=[];
            for(const [target,key] of [[IDBFactory.prototype,"open"],[IDBFactory.prototype,"deleteDatabase"],
                [Storage.prototype,"setItem"],[Storage.prototype,"removeItem"],[URL,"createObjectURL"],[globalThis,"fetch"]]) {
                const original=target[key];
                target[key]=function(...args){guardedCalls.push(key);return original.apply(this,args);};
            }
        `});
        await send("Page.navigate",{url:pathToFileURL(file).href});
        await expect("!!window.lockedTest && document.querySelector('#c1-lock').dataset.authorization==='LOCKED'");
        assert.equal(await read("document.querySelector('#practice-panel').hidden"),true);
        const android=process.argv.includes("--android");
        const instructions=await read("document.querySelector('#c1-activation-steps')?.innerText");
        assert.match(instructions,android ? /初始化本机测试工作区/ : /导出测试申请.*\n.*\n.*导入测试许可/s);
        await click("button[data-action=help]");
        assert.equal(await read("document.querySelector('#c1-result').dataset.code"),"HELP");
        await click("[data-action=diagnostics]");
        assert.equal(await read("document.querySelector('#c1-result').dataset.code"),"LOCKED");
        await read("document.querySelector('#c1-backup-panel').open=true");
        const result="#c1-backup-result";
        const check=()=>click("[data-action=backup-format]");
        const code=name=>expect("document.querySelector("+JSON.stringify(result)+").dataset.code==="+JSON.stringify(name));
        await check();
        await code("FORMAT_NO_FILE");
        const fixture=process.argv[android ? 4:3];
        const bytes=fs.readFileSync(fixture,"utf8");
        const parsed=JSON.parse(bytes);
        assert.equal(parsed.schemaVersion,7);
        const sentinel=parsed.data.learning.catalog.questions[0].prompt;
        const refuse=structuredClone(parsed);
        refuse.data.media=[];
        refuse.digest=require("node:crypto").createHash("sha256").update(JSON.stringify(refuse.data)).digest("hex");
        const fixtures=[
            ["__private_fixture__-v7.json",bytes,"FORMAT_RECOGNIZED"],
            ["__private_fixture__-higher.json",JSON.stringify({...parsed,schemaVersion:999999}),"FORMAT_UNSUPPORTED"],
            ["__private_fixture__-unknown.json",JSON.stringify({...parsed,kind:"another-document"}),"FORMAT_UNSUPPORTED"],
            ["__private_fixture__-checksum.json",JSON.stringify({...parsed,digest:"0".repeat(64)}),"FORMAT_INVALID"],
            ["__private_fixture__-media.json",JSON.stringify(refuse),"FORMAT_INVALID"],
            ["__private_fixture__-duplicate.json",bytes.replace('"schemaVersion":7','"schemaVersion":7,"schemaVersion":7'),"FORMAT_INVALID"],
            ["__private_fixture__-broken.json","{ unparseable "+sentinel,"FORMAT_INVALID"],
            ["__private_fixture__-oversized.json"," ".repeat(512*1024+1),"FORMAT_INVALID"]
        ];
        assert.notEqual(fixtures[5][1],bytes);
        for(const [name,content,outcome] of fixtures) {
            const sample=path.join(dir,name);
            fs.writeFileSync(sample,content);
            await fileInput("#c1-backup",[sample]);
            await check();
            await code(outcome);
            assert.doesNotMatch(await read("document.querySelector('#c1-lock').innerText"),/__private_fixture__|file:\/\/|[A-Fa-f0-9]{64}/);
            assert.ok(!(await read("document.querySelector('#c1-lock').innerText")).includes(sentinel));
            assert.equal(await read("document.querySelector('#c1-backup').files.length"),0);
            assert.equal(await read("document.querySelector('#practice-panel').hidden"),true);
        }
        await read("lockedTest.holdCheck()");
        await fileInput("#c1-backup",[path.join(dir,"__private_fixture__-v7.json")]);
        await check();
        await expect("!!window.releaseCheck");
        assert.equal(await read("document.querySelector('#c1-backup').disabled"),true);
        assert.equal(await read("document.querySelector('[data-action=backup-format]').disabled"),true);
        await read("lockedTest.invalidateCheck(); releaseCheck()");
        await code("FORMAT_IDLE");
        assert.equal(await read("document.querySelector('#c1-backup').disabled"),false);
        if(!android) {
            await read("lockedTest.holdLicense(); window.originalLicenseResult=lockedTest.startLicenseRead(); 0");
            await expect("!!window.releaseLicense");
            assert.equal(await read("document.querySelector('#c1-license').disabled"),true);
            assert.equal(await read("document.querySelector('[data-action=activate]').disabled"),true);
            assert.equal(await read("lockedTest.startLicenseRead()"),"LOCKED");
            await read("lockedTest.invalidateCheck(); releaseLicense(); 0");
            assert.equal(await read("originalLicenseResult"),"LOCKED");
            assert.equal(await read("document.querySelector('#c1-result').dataset.code"),"LOCKED");
            assert.equal(await read("document.querySelector('#c1-license').disabled"),false);
        }
        assert.deepEqual(await read("lockedTest.layerChecks()"),["LOCKED","LOCKED","LOCKED"]);
        assert.deepEqual(await read("guardedCalls"),[]);
        await size(390,780,true);
        assert.equal(await read("document.documentElement.scrollWidth<=innerWidth"),true);
        await saveImage("locked-mobile.png");
        await size(1120,790);
        await saveImage("locked-desktop.png");
        console.log(JSON.stringify({result:"PASS",evidence:dir,platform:android?"android":"windows",readOnly:"v7 valid, future/unknown, invalid digest, damaged media, duplicate JSON, malformed and oversized",storageCalls:0}));
    } finally { ws.close(); }
}
run().catch(error=>{
    fs.writeFileSync(path.join(dir,"failure.json"),JSON.stringify({error:error.stack}));
    console.error(error.stack);process.exitCode=1;
}).finally(()=>browser.kill());
