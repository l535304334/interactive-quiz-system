"use strict";
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {test}=require("node:test");
const {openSeller,PAID_REISSUE_CENTS,freeWindowEnd}=require("../../src/seller-tools/virtual-seller.cjs");

const start=Date.UTC(2026,0,10), hour=3600000;
const keys=()=>crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
const canonical=value=>JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)));
const artifacts={windows:"a".repeat(64),android:"b".repeat(64)};
const signers={windows:keys(),android:keys()};
const envs={w:keys(),a:keys(),other:keys(),next:keys()};
const root=fs.mkdtempSync(path.join(os.tmpdir(),"tiku-seller-test-"));
const runsBase=path.join(root,"runs");
fs.mkdirSync(runsBase,{recursive:true});
const file=leaf=>path.join(root,leaf+".sqlite");

function request(id, orderRef, platform, env, extra={}) {
    const jwk=env.publicKey.export({format:"jwk"});
    const raw=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]);
    const claim={requestVersion:"1",productId:"tiku-v1-order-simulation",requestId:id,orderRef,platform,sku:"dual",
        artifact:artifacts[platform],envKeyHash:hash(raw),...extra};
    const nonce=crypto.randomBytes(32);
    const frame=Buffer.concat([Buffer.from("TIKU-ORDER-SIMULATION-"+platform.toUpperCase()+"-REQUEST\n1\n"+hash(canonical(claim))+"\n"+claim.artifact+"\n"),nonce]);
    const signature=crypto.sign("sha256",frame,{key:env.privateKey,dsaEncoding:"ieee-p1363"});
    return {claim,raw:raw.toString("base64"),nonce:nonce.toString("base64"),signature:signature.toString("base64")};
}
function verify(signed, platform) {
    const envelope=JSON.parse(signed);
    assert.equal(envelope.keyId,"order-simulation-"+platform);
    const bytes=Buffer.from(envelope.payloadBase64url,"base64url");
    const frame=Buffer.concat([Buffer.from("TIKU-ORDER-SIMULATION-"+platform.toUpperCase()+"-LICENSE\n1\n"+envelope.keyId+"\n"),bytes]);
    assert.ok(crypto.verify("sha256",frame,{key:signers[platform].publicKey,dsaEncoding:"ieee-p1363"},
        Buffer.from(envelope.signatureBase64url,"base64url")));
    return JSON.parse(bytes);
}
const order=(ref,extra={})=>({ref,sku:"dual",paidCents:3900,paidAt:start,version:"1.0.0",exerciseFreeUntil:start+365*24*hour,...extra});
function harness(name) {
    let value=start, db;
    const open=()=>openSeller(file(name),{artifacts,signerKeys:{windows:signers.windows.privateKey,android:signers.android.privateKey},now:()=>value});
    db=open();
    return { get db(){return db;}, at(n){value=start+hour*n;}, reopen(){db?.close();db=open();}, close(){db?.close();db=null;} };
}
function receive(h, ref, req, arrived, receipt, reachable=true) {
    return h.db.receive(ref,req,{receivedAt:start+hour*arrived,receiptRef:receipt,returnAvailable:reachable});
}

test("invalid proof is recorded, duplicate arrivals preserve first valid time, dual deadlines are independent",()=>{
    const h=harness("first"), ref="SIM-001";
    try {
        assert.throws(()=>h.db.register(order(ref,{paidCents:1900})),/ORDER_PAYMENT/);
        h.db.register(order(ref));
        h.at(12);
        let w=request("REQ-W",ref,"windows",envs.w);
        assert.equal(receive(h,ref,{...w,signature:Buffer.alloc(64).toString("base64")},1,"MSG-BAD").reason,"REQUEST_PROOF");
        assert.equal(receive(h,ref,w,2,"MSG-NORETURN",false).reason,"RETURN_CHANNEL");
        assert.equal(receive(h,ref,w,3,"MSG-FIRST").valid,true);
        assert.equal(receive(h,ref,w,10,"MSG-REPEAT").valid,true);
        assert.deepEqual(receive(h,ref,w,10,"MSG-REPEAT"),receive(h,ref,w,10,"MSG-REPEAT"));
        assert.equal(receive(h,ref,request("REQ-W",ref,"windows",envs.other),11,"MSG-ID-CONFLICT").reason,"REQUEST_CONFLICT");
        h.at(27);
        const first=h.db.issue(ref,"REQ-W");
        assert.equal(first.onTime,true);
        assert.equal(first.firstValidReceivedAt,start+3*hour);
        const license=verify(first.original,"windows");
        assert.equal(license.issueKind,"initial");
        assert.equal(license.reissueIndex,"0");
        assert.equal(h.db.order(ref).remainingFreeReissues,2);
        h.reopen();
        assert.equal(h.db.issue(ref,"REQ-W").original,first.original);
        h.at(54);
        assert.equal(receive(h,ref,request("REQ-A",ref,"android",envs.a),29,"MSG-ANDROID").valid,true);
        const android=h.db.issue(ref,"REQ-A");
        assert.equal(verify(android.original,"android").platform,"android");
        assert.equal(android.onTime,false);
        assert.equal(android.firstValidReceivedAt,start+29*hour);
        assert.equal(h.db.order(ref).issued.length,2);
        assert.equal(h.db.order(ref).arrivals.filter(x=>x.valid===false).length,3);
    } finally {h.close();}
});

test("same originals do not consume quota, paid reissue needs owner decision, send and confirmation stay separate",()=>{
    const h=harness("reissue"), ref="SIM-002";
    try {
        h.db.register(order(ref));
        h.at(10);
        receive(h,ref,request("REQ-W1",ref,"windows",envs.w),2,"WR1");
        receive(h,ref,request("REQ-A1",ref,"android",envs.a),3,"AR1");
        const first=h.db.issue(ref,"REQ-W1");
        const firstId=verify(first.original,"windows").licenseId;
        h.db.issue(ref,"REQ-A1");
        assert.throws(()=>h.db.confirmBuyer(ref,firstId),/NOT_SENT/);
        h.db.recordSend(ref,firstId,{ref:"S-FAIL",result:"failed"});
        assert.equal(h.db.order(ref).issued.find(x=>x.id===firstId).delivery,"send-failed");
        h.at(11);
        h.db.recordSend(ref,firstId,{ref:"S-OK",result:"sent"});
        assert.equal(h.db.order(ref).issued.find(x=>x.id===firstId).delivery,"sent-unconfirmed");
        h.at(12);
        h.db.confirmBuyer(ref,firstId);
        assert.equal(h.db.order(ref).issued.find(x=>x.id===firstId).delivery,"confirmed");
        receive(h,ref,request("REQ-W-SAME",ref,"windows",envs.w),12,"WR-SAME");
        assert.equal(h.db.issue(ref,"REQ-W-SAME").original,first.original);
        assert.equal(h.db.order(ref).remainingFreeReissues,2);
        receive(h,ref,request("REQ-W2",ref,"windows",envs.other),12,"WR2");
        const replacement=h.db.issue(ref,"REQ-W2");
        assert.equal(verify(replacement.original,"windows").reissueIndex,"1");
        receive(h,ref,request("REQ-A2",ref,"android",envs.next),12,"AR2");
        assert.equal(verify(h.db.issue(ref,"REQ-A2").original,"android").reissueIndex,"2");
        receive(h,ref,request("REQ-W-HISTORIC",ref,"windows",envs.w),12,"WR-HISTORIC");
        assert.equal(h.db.issue(ref,"REQ-W-HISTORIC").original,first.original);

        receive(h,ref,request("REQ-W3",ref,"windows",envs.next),12,"WR3");
        assert.throws(()=>h.db.issue(ref,"REQ-W3"),/PAID_REISSUE_DECISION/);
        h.reopen();
        assert.equal(h.db.issue(ref,"REQ-W2").original,replacement.original);
        assert.equal(h.db.order(ref).remainingFreeReissues,0);
        assert.equal(h.db.order(ref).issued.length,4);
        assert.equal(h.db.order(ref).deliveries.length,2);
    } finally {h.close();}
});

test("time reversal and missing cutoff prevent reissue; signing failures leave no order allocation",()=>{
    const h=harness("atomic"), ref="SIM-003";
    try {
        h.db.register(order(ref,{exerciseFreeUntil:null}));
        h.at(10);
        receive(h,ref,request("REQ-W1",ref,"windows",envs.w),10,"W1");
        h.at(9);
        assert.throws(()=>h.db.issue(ref,"REQ-W1"),/CLOCK_REVERSED/);
        assert.equal(h.db.order(ref).issued.length,0);
        h.at(11);
        const sign=crypto.sign;
        try {
            crypto.sign=()=>{throw Error("synthetic signing refusal");};
            assert.throws(()=>h.db.issue(ref,"REQ-W1"),/synthetic signing refusal/);
        } finally {crypto.sign=sign;}
        h.reopen();
        assert.equal(h.db.order(ref).issued.length,0);
        const first=h.db.issue(ref,"REQ-W1");
        assert.equal(h.db.issue(ref,"REQ-W1").original,first.original);
        receive(h,ref,request("REQ-W2",ref,"windows",envs.next),11,"W2");
        assert.throws(()=>h.db.issue(ref,"REQ-W2"),/REISSUE_WINDOW_DECISION/);
        assert.equal(h.db.order(ref).issued.length,1);
    } finally {h.close();}
});

test("24-hour SLA measures observed durable persistence; an unobserved commit never earns a pass",()=>{
    const h=harness("durable-time"), ref="SIM-004";
    try {
        h.db.register(order(ref));
        h.at(2);
        receive(h,ref,request("REQ-W1",ref,"windows",envs.w),2,"W-ARRIVE");
        h.at(26);
        const signer=crypto.sign;
        try {
            crypto.sign=(...args)=>{h.at(27);return signer(...args);};
            const issued=h.db.issue(ref,"REQ-W1");
            assert.equal(issued.signedAt,start+27*hour);
            assert.equal(issued.onTime,false);
        } finally {crypto.sign=signer;}
        const h2=harness("durable-time-obs"), control="SIM-OBS";
        try {
            h2.at(0);h2.db.register(order(control));
            h2.at(2);receive(h2,control,request("REQ-A1",control,"android",envs.a),2,"OBS-ARRIVE");
            try {
                crypto.sign=(...args)=>{h2.at(1);return signer(...args);};
                const issued=h2.db.issue(control,"REQ-A1");
                assert.equal(issued.signedAt,null);
                assert.equal(issued.onTime,null);
            } finally {crypto.sign=signer;}
            h2.reopen();h2.at(3);
            assert.equal(h2.db.issue(control,"REQ-A1").signedAt,null);
            assert.equal(h2.db.order(control).issued.length,1);
        } finally {h2.close();}
    } finally {h.close();}
});

test("clock rollback after a later verified resend cannot pass first signing",()=>{
    const h=harness("clock-high-water"), ref="SIM-006";
    try {
        h.db.register(order(ref));
        const req=request("REQ-W1",ref,"windows",envs.w);
        h.at(12);receive(h,ref,req,1,"WINDOWS-EARLY");
        h.at(30);receive(h,ref,req,30,"WINDOWS-LATE");
        h.at(22);assert.throws(()=>h.db.issue(ref,"REQ-W1"),/CLOCK_REVERSED/);
        assert.equal(h.db.order(ref).issued.length,0);
        h.at(30);assert.equal(h.db.issue(ref,"REQ-W1").onTime,false);
    } finally {h.close();}
});

test("unrelated SQLite file is rejected before its WAL settings can change",()=>{
    const {DatabaseSync}=require("node:sqlite");
    const unrelated=file("unrelated");
    const d=new DatabaseSync(unrelated);
    try {
        d.exec("CREATE TABLE sample (data TEXT); PRAGMA journal_mode=WAL;");
        assert.throws(()=>openSeller(unrelated,{artifacts,signerKeys:{windows:signers.windows.privateKey,android:signers.android.privateKey}}),/SIMULATION_DOMAIN/);
        assert.equal(d.prepare("PRAGMA journal_mode").get().journal_mode,"wal");
        assert.equal(d.prepare("SELECT COUNT(*) AS n FROM sample").get().n,0);
    } finally {d.close();}
});

test("observed durable completion on one platform blocks a backdated first issue on the other",()=>{
    const h=harness("earned-time"), ref="SIM-007";
    try {
        h.db.register(order(ref));
        h.at(2);receive(h,ref,request("REQ-W",ref,"windows",envs.w),2,"ARR-W");
        receive(h,ref,request("REQ-A",ref,"android",envs.a),2,"ARR-A");
        h.at(22);
        const sign=crypto.sign;
        try {crypto.sign=(...args)=>{h.at(30);return sign(...args);};h.db.issue(ref,"REQ-W");}
        finally {crypto.sign=sign;}
        h.at(23);
        assert.throws(()=>h.db.issue(ref,"REQ-A"),/CLOCK_REVERSED/);
        assert.equal(h.db.order(ref).issued.length,1);
    } finally {h.close();}
});

function simulationCli(sandbox) {
    const {spawn}=require("node:child_process");
    const command=path.resolve(__dirname,"../../src/seller-tools/seller-cli.cjs");
    return (action,body)=>new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,[command,sandbox,action],{
            windowsHide:true,stdio:["pipe","pipe","pipe"],
            env:{...process.env,TIKU_SELLER_RUNS_DIR:runsBase}
        });
        let output="",error="";
        child.stdout.on("data",chunk=>output+=chunk);
        child.stderr.on("data",chunk=>error+=chunk);
        child.on("error",reject);
        child.stdin.on("error",reject);
        child.on("close",code=>{
            if(code!==0) {reject(Error(error));return;}
            try {resolve(JSON.parse(output));} catch(e) {reject(e);}
        });
        child.stdin.end(JSON.stringify(body));
    });
}

test("two seller CLI processes share one original and export byte-for-byte",async()=>{
    const sandbox="sim-"+crypto.randomBytes(8).toString("hex");
    const runRoot=path.join(runsBase,sandbox);
    const call=simulationCli(sandbox);
    const simulation=await call("init",{artifacts});
    assert.equal(simulation.kind,"TEST-ONLY");
    assert.ok(Object.values(simulation.publicKeys).every(x=>x.crv==="P-256" && !Object.hasOwn(x,"d")));
    const ref="SIM-CLI";
    await call("register",order(ref,{paidAt:Date.now()-2*hour,exerciseFreeUntil:null}));
    const req=request("REQ-CLI",ref,"windows",envs.w);
    await call("receive",{orderRef:ref,request:req,arrival:{receivedAt:Date.now()-hour,receiptRef:"MSG-CLI",returnAvailable:true}});
    const issueBody={orderRef:ref,requestId:"REQ-CLI"};
    const results=await Promise.all([call("issue",issueBody),call("issue",issueBody)]);
    assert.equal(results[0].licenseId,results[1].licenseId);
    assert.equal(results[0].file,results[1].file);
    const {licenseId}=results[0], exportPath=path.join(runRoot,results[0].file);
    const original=fs.readFileSync(exportPath);
    const envelope=JSON.parse(original);
    const bytes=Buffer.from(envelope.payloadBase64url,"base64url");
    const frame=Buffer.concat([Buffer.from("TIKU-ORDER-SIMULATION-WINDOWS-LICENSE\n1\n"+envelope.keyId+"\n"),bytes]);
    assert.ok(crypto.verify("sha256",frame,{key:crypto.createPublicKey({format:"jwk",key:simulation.publicKeys.windows}),dsaEncoding:"ieee-p1363"},
        Buffer.from(envelope.signatureBase64url,"base64url")));
    assert.equal((await call("export",{orderRef:ref,licenseId})).file,results[0].file);
    assert.deepEqual(fs.readFileSync(exportPath),original);
    await call("send",{orderRef:ref,licenseId,send:{ref:"CLI-FAILED",result:"failed"}});
    await call("send",{orderRef:ref,licenseId,send:{ref:"CLI-SENT",result:"sent"}});
    assert.equal((await call("order",{orderRef:ref})).issued[0].delivery,"sent-unconfirmed");
    await call("confirm",{orderRef:ref,licenseId});
    const final=await call("order",{orderRef:ref});
    assert.equal(final.issued.length,1);
    assert.equal(final.issued[0].delivery,"confirmed");
    assert.equal(final.remainingFreeReissues,2);
    fs.writeFileSync(path.join(root,"cli-workflow.json"),JSON.stringify({
        sandbox,originalSHA256:hash(original),sameOriginal:true,scope:"synthetic/process-to-process",state:final
    },null,2));
    console.log("CLI exercise evidence:",path.join(root,"cli-workflow.json"));
});

test("seller backup restores from independently stored keyring and closed order ledger",async()=>{
    const runFolder=name=>path.join(runsBase,name);
    const keyring=directory=>path.join(directory,"keys","simulation-keyring.json");
    const ledger=directory=>path.join(directory,"orders","exercise.sqlite");
    const suffix=crypto.randomBytes(6).toString("hex");
    const sourceName="sim-original-"+suffix, restoredName="sim-recovered-"+suffix, foreignName="sim-mismatched-"+suffix;
    const source=runFolder(sourceName), restored=runFolder(restoredName), foreign=runFolder(foreignName);
    const call=simulationCli(sourceName), recover=simulationCli(restoredName), mismatch=simulationCli(foreignName);
    const copy=(a,b)=>{fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL);assert.equal(hash(fs.readFileSync(a)),hash(fs.readFileSync(b)));};
    const ref="SIM-RECOVERY", receivedAt=Date.now()-hour;
    const {publicKeys}=await call("init",{artifacts});
    await call("register",order(ref,{paidAt:receivedAt-hour,exerciseFreeUntil:receivedAt+365*24*hour}));
    const apply=async(operate,id,platform,env)=>{
        const arrival={receivedAt,receiptRef:"MSG-"+id,returnAvailable:true};
        assert.equal((await operate("receive",{orderRef:ref,request:request(id,ref,platform,env),arrival})).valid,true);
        return operate("issue",{orderRef:ref,requestId:id});
    };
    const initial=await apply(call,"WIN-FIRST","windows",envs.w);
    await apply(call,"ANDROID-FIRST","android",envs.a);
    await apply(call,"WIN-REPLACEMENT","windows",envs.other);
    await call("send",{orderRef:ref,licenseId:initial.licenseId,send:{ref:"SEND-ORIGINAL",result:"sent"}});
    await call("confirm",{orderRef:ref,licenseId:initial.licenseId});
    const original=fs.readFileSync(path.join(source,initial.file));
    const prior=await call("order",{orderRef:ref});
    assert.equal(prior.remainingFreeReissues,1);
    const keyBackup=path.join(fs.mkdtempSync(path.join(source,"sim-key-backup-")),"simulation-keyring.json");
    const orderBackup=path.join(fs.mkdtempSync(path.join(root,"order-backup-")),"exercise.sqlite");
    assert.ok(["-journal","-wal","-shm"].every(ext=>!fs.existsSync(ledger(source)+ext)));
    copy(keyring(source),keyBackup);
    copy(ledger(source),orderBackup);

    for(const lane of ["orders","keys"])fs.mkdirSync(path.join(restored,lane),{recursive:true});
    copy(keyBackup,keyring(restored));
    await assert.rejects(recover("order",{orderRef:ref}),/SIMULATION_MATERIAL_MISSING/);
    await assert.rejects(recover("init",{artifacts}),/SIMULATION_MATERIAL_MISSING/);
    assert.equal(fs.existsSync(ledger(restored)),false);
    const missingBothName="sim-missing-both-"+suffix, missingBoth=runFolder(missingBothName);
    const oldExport=path.join(missingBoth,initial.file);
    fs.mkdirSync(path.dirname(oldExport),{recursive:true});
    copy(path.join(source,initial.file),oldExport);
    await assert.rejects(simulationCli(missingBothName)("init",{artifacts}),/SIMULATION_MATERIAL_MISSING/);
    assert.equal(fs.existsSync(keyring(missingBoth)),false);
    assert.equal(fs.existsSync(ledger(missingBoth)),false);
    assert.deepEqual(fs.readFileSync(oldExport),original);

    const unrelated=await mismatch("init",{artifacts});
    assert.notDeepEqual(unrelated.publicKeys,publicKeys);
    const mismatchName="sim-wrong-key-"+suffix, wrong=runFolder(mismatchName);
    for(const lane of ["orders","keys"])fs.mkdirSync(path.join(wrong,lane),{recursive:true});
    copy(keyring(foreign),keyring(wrong));
    copy(orderBackup,ledger(wrong));
    const wrongHash=hash(fs.readFileSync(ledger(wrong)));
    await assert.rejects(simulationCli(mismatchName)("order",{orderRef:ref}),/SIMULATION_DOMAIN/);
    assert.equal(hash(fs.readFileSync(ledger(wrong))),wrongHash);

    copy(orderBackup,ledger(restored));
    assert.deepEqual(await recover("order",{orderRef:ref}),prior);
    const replay=await recover("issue",{orderRef:ref,requestId:"WIN-FIRST"});
    assert.equal(replay.licenseId,initial.licenseId);
    assert.deepEqual(fs.readFileSync(path.join(restored,replay.file)),original);
    const next=await apply(recover,"ANDROID-REPLACEMENT","android",envs.next);
    const envelope=JSON.parse(fs.readFileSync(path.join(restored,next.file),"utf8"));
    const payload=Buffer.from(envelope.payloadBase64url,"base64url");
    const proof=Buffer.concat([Buffer.from("TIKU-ORDER-SIMULATION-ANDROID-LICENSE\n1\n"+envelope.keyId+"\n"),payload]);
    const restoredKey=crypto.createPublicKey({format:"jwk",key:publicKeys.android});
    assert.ok(crypto.verify("sha256",proof,{key:restoredKey,dsaEncoding:"ieee-p1363"},Buffer.from(envelope.signatureBase64url,"base64url")));
    assert.equal(JSON.parse(payload).reissueIndex,"2");
    assert.equal((await recover("order",{orderRef:ref})).remainingFreeReissues,0);
    assert.deepEqual(await call("order",{orderRef:ref}),prior);
    fs.writeFileSync(path.join(root,"backup-recovery.json"),JSON.stringify({scope:"TEST-ONLY",source:sourceName,restored:restoredName,
        orderSnapshotSHA256:hash(fs.readFileSync(orderBackup)),originalSHA256:hash(original),
        originalByteIdentical:true,sharedQuotaBefore:1,sharedQuotaAfter:0,wrongOrMissingMaterialRejected:true},null,2),{flag:"wx"});
    console.log("Cold key and ledger recovery evidence:",path.join(root,"backup-recovery.json"));
});

test("a killed writer leaves a hot journal that reopens without changing earlier orders",async()=>{
    const {spawn}=require("node:child_process");
    const h=harness("hot-journal"), ref="SIM-008", location=file("hot-journal");
    h.db.register(order(ref));
    const before=h.db.order(ref);
    h.close();
    const code=`
        const {DatabaseSync}=require("node:sqlite");
        const d=new DatabaseSync(process.argv[1]);
        d.exec("PRAGMA cache_size=4; PRAGMA cache_spill=ON; BEGIN IMMEDIATE; CREATE TABLE partial (value TEXT);");
        d.prepare("UPDATE orders SET version='incomplete'").run();
        const insert=d.prepare("INSERT INTO partial VALUES(?)");
        for(let row=0;row<128;row++) insert.run("x".repeat(16384));
        console.log("READY");
        setInterval(()=>{},1000);
    `;
    const child=spawn(process.execPath,["-e",code,location],{windowsHide:true,stdio:["ignore","pipe","pipe"]});
    try {
        await new Promise((resolve,reject)=>{
            let output="",err="";
            child.on("error",reject);child.stderr.on("data",buffer=>err+=buffer);
            child.once("exit",value=>reject(Error("writer exited early: "+value+" "+err)));
            child.stdout.on("data",buffer=>{output+=buffer;if(output.includes("READY"))resolve();});
        });
        assert.ok(fs.statSync(location+"-journal").size>512);
        const exited=new Promise(resolve=>child.once("exit",(_,signal)=>resolve(signal)));
        assert.equal(child.kill("SIGKILL"),true);
        assert.equal(await exited,"SIGKILL");
        assert.ok(fs.readFileSync(location+"-journal").subarray(0,8).some(byte=>byte!==0));
        h.reopen();
        assert.equal(fs.existsSync(location+"-journal"),false);
        assert.deepEqual(h.db.order(ref),before);
        h.close();
    } finally {
        if(child.exitCode===null && child.signalCode===null) child.kill();
    }
});

test("single-platform scope, wrong build, and explicit exercise deadline remain separate",()=>{
    const h=harness("order-scope"), ref="SIM-ONLY-W";
    try {
        h.db.register(order(ref,{sku:"windows",paidCents:1900,exerciseFreeUntil:start+12*hour}));
        h.at(4);
        assert.equal(receive(h,ref,request("REQ-SCOPE",ref,"android",envs.a,{sku:"windows"}),1,"WRONG-PLATFORM").reason,"ORDER_SCOPE");
        assert.equal(receive(h,ref,request("REQ-BUILD",ref,"windows",envs.w,{sku:"windows",artifact:"c".repeat(64)}),2,"WRONG-BUILD").reason,"REQUEST_ARTIFACT");
        assert.equal(receive(h,ref,request("REQ-ALLOWED",ref,"windows",envs.w,{sku:"windows"}),3,"VALID-BUILD").valid,true);
        const original=h.db.issue(ref,"REQ-ALLOWED");
        assert.equal(verify(original.original,"windows").sku,"windows");
        h.at(12);
        receive(h,ref,request("REQ-EXPIRED",ref,"windows",envs.other,{sku:"windows"}),12,"EXPIRED-REQUEST");
        assert.throws(()=>h.db.issue(ref,"REQ-EXPIRED"),/PAID_REISSUE_DECISION/);
        assert.equal(h.db.order(ref).issued.length,1);
        assert.equal(h.db.order(ref).remainingFreeReissues,2);
    } finally {h.close();}
});

test("U-10 ruled: natural-year window with leap-day rollover and 10 CNY paid reissue",()=>{
    assert.equal(PAID_REISSUE_CENTS,1000);
    assert.equal(freeWindowEnd(Date.parse("2026-01-10T08:00:00+08:00")),Date.parse("2027-01-10T08:00:00+08:00"));
    assert.equal(freeWindowEnd(Date.parse("2024-02-29T10:30:00+08:00")),Date.parse("2025-03-01T10:30:00+08:00"));
    const h=harness("u10-paid"), ref="SIM-U10-PAID";
    try {
        // Omitting exerciseFreeUntil auto-computes natural year end in Asia/Singapore
        h.db.register({ref,sku:"dual",paidCents:3900,paidAt:start,version:"1.0.0"});
        assert.equal(h.db.order(ref).order.exerciseFreeUntil,freeWindowEnd(start));
        h.at(2);
        receive(h,ref,request("REQ-INIT",ref,"windows",envs.w),1,"R0");
        h.db.issue(ref,"REQ-INIT");
        receive(h,ref,request("REQ-F1",ref,"windows",envs.other),2,"R1");
        h.db.issue(ref,"REQ-F1");
        receive(h,ref,request("REQ-F2",ref,"windows",envs.next),2,"R2");
        h.db.issue(ref,"REQ-F2");
        assert.equal(h.db.order(ref).remainingFreeReissues,0);
        const extraEnv=keys();
        receive(h,ref,request("REQ-P1",ref,"windows",extraEnv),2,"R3");
        assert.throws(()=>h.db.issue(ref,"REQ-P1"),/PAID_REISSUE_DECISION/);
        assert.throws(()=>h.db.issue(ref,"REQ-P1",{paidReissueCents:900,paymentRef:"PAY-BAD"}),/PAID_REISSUE_AMOUNT/);
        const paid=h.db.issue(ref,"REQ-P1",{paidReissueCents:1000,paymentRef:"PAY-10-001"});
        assert.equal(verify(paid.original,"windows").reissueIndex,"3");
        assert.equal(h.db.order(ref).paidReissuesCount,1);
        assert.equal(h.db.order(ref).remainingFreeReissues,0);
        // Re-using same paymentRef for another new environment is blocked
        const extraEnv2=keys();
        receive(h,ref,request("REQ-P2",ref,"windows",extraEnv2),2,"R4");
        assert.throws(()=>h.db.issue(ref,"REQ-P2",{paidReissueCents:1000,paymentRef:"PAY-10-001"}),/PAID_REISSUE_CONFLICT/);
        const paid2=h.db.issue(ref,"REQ-P2",{paidReissueCents:1000,paymentRef:"PAY-10-002"});
        assert.equal(verify(paid2.original,"windows").reissueIndex,"4");
        assert.equal(h.db.order(ref).paidReissuesCount,2);
        // Idempotent retry with matching paymentRef succeeds, mismatched paymentRef conflicts
        assert.equal(h.db.issue(ref,"REQ-P1",{paidReissueCents:1000,paymentRef:"PAY-10-001"}).licenseId,paid.licenseId);
        assert.throws(()=>h.db.issue(ref,"REQ-P1",{paidReissueCents:1000,paymentRef:"PAY-10-999"}),/PAID_REISSUE_CONFLICT/);
        // Free-reissue or same-environment calls reject unexpected paid options
        assert.throws(()=>h.db.issue(ref,"REQ-F1",{paidReissueCents:1000,paymentRef:"PAY-10-003"}),/PAID_REISSUE_CONFLICT/);
        receive(h,ref,request("REQ-SAME-ENV",ref,"windows",extraEnv),2,"R5");
        assert.throws(()=>h.db.issue(ref,"REQ-SAME-ENV",{paidReissueCents:1000,paymentRef:"PAY-10-004"}),/PAID_REISSUE_UNEXPECTED/);
        // Upper-bound overflow in freeWindowEnd throws instead of returning NaN
        assert.throws(()=>freeWindowEnd(8640000000000000),/REISSUE_WINDOW_DECISION/);
    } finally {h.close();}
});

test("global monotonic high-water clock blocks cross-order rollback and unexpected paid options in free window",()=>{
    const h=harness("global-clock-and-free-paid"), refA="SIM-CLK-A", refB="SIM-CLK-B";
    try {
        h.db.register(order(refA,{paidAt:start,exerciseFreeUntil:start+24*hour}));
        h.at(2);
        receive(h,refA,request("REQ-A1",refA,"windows",envs.w),1,"A-R1");
        h.db.issue(refA,"REQ-A1");
        // Free reissue within window rejects unexpected paid option instead of silently dropping receipt
        receive(h,refA,request("REQ-A2",refA,"windows",envs.other),2,"A-R2");
        assert.throws(()=>h.db.issue(refA,"REQ-A2",{paidReissueCents:1000,paymentRef:"PAY-FREE-ERR"}),/PAID_REISSUE_UNEXPECTED/);
        h.db.issue(refA,"REQ-A2");
        // Advance clock past order A's free window via order B
        h.at(48);
        h.db.register(order(refB,{paidAt:start+40*hour,exerciseFreeUntil:start+100*hour}));
        receive(h,refB,request("REQ-B1",refB,"windows",envs.w),41,"B-R1");
        h.db.issue(refB,"REQ-B1");
        // Roll back host clock into order A's old free window: blocked by global high-water
        h.at(12);
        assert.throws(()=>receive(h,refA,request("REQ-A3",refA,"windows",envs.next),12,"A-R3"),/CLOCK_REVERSED/);
    } finally {h.close();}
});

test("CLI uses DPAPI encrypted keyring without plaintext PEM and passes U-10 paid reissue options",async()=>{
    const sandbox="sim-u10-cli-"+crypto.randomBytes(6).toString("hex");
    const call=simulationCli(sandbox), ref="SIM-CLI-U10";
    const paidAt=Date.now()-4*hour;
    const init=await call("init",{artifacts});
    const keyringPath=path.join(runsBase,sandbox,"keys","simulation-keyring.json");
    const keyringRaw=fs.readFileSync(keyringPath,"utf8");
    assert.equal(keyringRaw.includes("BEGIN PRIVATE KEY"),false,"Plaintext PEM must not be written to disk");
    assert.equal(JSON.parse(keyringRaw).format,"dpapi-v2");
    await call("register",order(ref,{paidAt,exerciseFreeUntil:paidAt+2*hour}));
    const recv=async(id,env)=>{
        const r=await call("receive",{orderRef:ref,request:request(id,ref,"windows",env),arrival:{receivedAt:paidAt+hour,receiptRef:"MSG-"+id,returnAvailable:true}});
        assert.equal(r.valid,true);
    };
    await recv("CLI-INIT",envs.w);
    const first=await call("issue",{orderRef:ref,requestId:"CLI-INIT"});
    assert.ok(first.licenseId.startsWith("simulation-"));
    // Free window already expired -> CLI issue without paid options fails; with paid options succeeds
    await recv("CLI-PAID1",envs.other);
    await assert.rejects(call("issue",{orderRef:ref,requestId:"CLI-PAID1"}),/PAID_REISSUE_DECISION/);
    const paid=await call("issue",{orderRef:ref,requestId:"CLI-PAID1",paidReissueCents:1000,paymentRef:"PAY-CLI-10"});
    assert.ok(paid.licenseId.startsWith("simulation-"));
    const exported=JSON.parse(fs.readFileSync(path.join(runsBase,sandbox,paid.file),"utf8"));
    const payload=JSON.parse(Buffer.from(exported.payloadBase64url,"base64url").toString("utf8"));
    assert.equal(payload.issueKind,"reissue");
    assert.equal(payload.reissueIndex,"1");
    assert.equal((await call("order",{orderRef:ref})).paidReissuesCount,1);
    assert.ok(init.publicKeys.windows.x && init.publicKeys.android.x);
});
