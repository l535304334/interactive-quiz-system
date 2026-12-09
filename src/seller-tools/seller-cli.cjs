#!/usr/bin/env node
"use strict";

const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {openSeller}=require("./virtual-seller.cjs");

const dpapiScript=[
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$item=[Console]::In.ReadToEnd()",
    "$encoded=[Convert]::FromBase64String($item.Substring(1))",
    "$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser",
    "if($item.StartsWith('P')) {$value=[Security.Cryptography.ProtectedData]::Protect($encoded,$null,$scope)}",
    "elseif($item.StartsWith('U')) {$value=[Security.Cryptography.ProtectedData]::Unprotect($encoded,$null,$scope)}",
    "else {throw 'Unknown protection operation'}",
    "[Console]::Write([Convert]::ToBase64String($value))"
].join("\n");

function dpapi(action,encoded) {
    try {
        return execFileSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-Command",dpapiScript],
            {input:action+encoded,encoding:"utf8",windowsHide:true,timeout:10000}).trim();
    } catch {
        throw Error("SIMULATION_KEY_PROTECTION_FAILED");
    }
}

const root=path.resolve(process.env.TIKU_SELLER_RUNS_DIR || path.resolve(__dirname,"../runs"));
const hex=/^[a-f0-9]{64}$/;
const licenseId=/^simulation-[a-f0-9-]{36}$/;
const commandSet=new Set(["init","register","receive","issue","export","send","confirm","order"]);

function existingRegular(filename) {
    const item=fs.lstatSync(filename,{throwIfNoEntry:false});
    if(item && !item.isFile()) throw Error("SIMULATION_FILE");
    return Boolean(item);
}

function atomicCreate(target,value) {
    existingRegular(target);
    const temporary=target+"."+crypto.randomUUID()+".pending";
    const handle=fs.openSync(temporary,"wx",0o600);
    try {
        try {fs.writeFileSync(handle,value,"utf8");fs.fsyncSync(handle);}
        finally {fs.closeSync(handle);}
        try {fs.linkSync(temporary,target);}
        catch(error) {
            if(error.code!=="EEXIST" || !existingRegular(target) || fs.readFileSync(target,"utf8")!==value) throw error;
        }
    } finally {fs.unlinkSync(temporary);}
}

function input() {
    const limit=32*1024, raw=Buffer.alloc(limit+1);
    let size=0;
    while(size<=limit) {
        const count=fs.readSync(0,raw,size,raw.length-size,null);
        if(!count) break;
        size+=count;
    }
    if(size<1 || size>limit) throw Error("SIMULATION_INPUT_SIZE");
    return JSON.parse(raw.toString("utf8",0,size));
}
function directory(base,name) {
    const target=path.join(base,name);
    fs.mkdirSync(target,{recursive:true});
    if(fs.lstatSync(target).isSymbolicLink() || path.dirname(fs.realpathSync(target))!==fs.realpathSync(base))
        throw Error("SIMULATION_DIRECTORY");
    return target;
}

function run() {
    const [sandbox,action,...args]=process.argv.slice(2);
    if(!/^sim-[a-z0-9-]{1,48}$/.test(sandbox ?? "") || !commandSet.has(action) || args.length)
        throw Error("Usage: node source/seller-cli.cjs sim-NAME ACTION < request.json");
    const rootParent=path.dirname(root);
    const runs=directory(rootParent,"runs");
    const data=input();
    if(action==="init" && (!hex.test(data.artifacts?.windows ?? "") || !hex.test(data.artifacts?.android ?? "")))
        throw Error("SIMULATION_ARTIFACT");
    const runPath=path.join(runs,sandbox);
    const previousRun=fs.lstatSync(runPath,{throwIfNoEntry:false});
    if(!previousRun) {
        if(action!=="init") throw Error("SIMULATION_MATERIAL_MISSING");
        fs.mkdirSync(runPath);
    }
    if(!fs.lstatSync(runPath).isDirectory() || path.dirname(fs.realpathSync(runPath))!==fs.realpathSync(runs))
        throw Error("SIMULATION_DIRECTORY");
    const keyFolder=directory(runPath,"keys"), storeFolder=directory(runPath,"orders"), exports=directory(runPath,"exports");
    const metadata=path.join(keyFolder,"simulation-keyring.json");
    const database=path.join(storeFolder,"exercise.sqlite");
    const hasLedger=existingRegular(database);
    const initialized=existingRegular(metadata);
    if(hasLedger!==initialized || (previousRun && !initialized)) throw Error("SIMULATION_MATERIAL_MISSING");
    if(action==="init") {
        const {artifacts}=data;
        if(!initialized) {
            const encryptedKeys=Object.fromEntries(["windows","android"].map(platform=>{
                const derB64=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({format:"der",type:"pkcs8"}).toString("base64");
                return [platform,dpapi("P",derB64)];
            }));
            atomicCreate(metadata,JSON.stringify({format:"dpapi-v2",artifacts,encryptedKeys}));
        }
    }
    const storedMeta=JSON.parse(fs.readFileSync(metadata,"utf8"));
    const {artifacts}=storedMeta;
    if(action==="init" && (data.artifacts.windows!==artifacts.windows || data.artifacts.android!==artifacts.android))
        throw Error("SIMULATION_DOMAIN");
    const signerKeys=storedMeta.format==="dpapi-v2"
        ? Object.fromEntries(["windows","android"].map(platform=>[platform,
            crypto.createPrivateKey({format:"der",type:"pkcs8",key:Buffer.from(dpapi("U",storedMeta.encryptedKeys[platform]),"base64")})]))
        : Object.fromEntries(["windows","android"].map(platform=>[platform,crypto.createPrivateKey(storedMeta.keys[platform])]));
    const seller=openSeller(database,{artifacts,signerKeys});
    try {
        function exportLicense(ref,id) {
            if(!licenseId.test(id ?? "")) throw Error("LICENSE_ID");
            const filename=path.join(exports,id+".json");
            atomicCreate(filename,seller.exportOriginal(ref,id));
            return path.relative(runPath,filename);
        }
        if(action==="init") return {sandbox,kind:"TEST-ONLY",ready:true,publicKeys:Object.fromEntries(
            Object.entries(signerKeys).map(([platform,key])=>[platform,crypto.createPublicKey(key).export({format:"jwk"})]))};
        if(action==="register"){seller.register(data);return seller.order(data.ref);}
        if(action==="receive")return seller.receive(data.orderRef,data.request,data.arrival);
        if(action==="issue") {
            const options=data.options ?? ((data.paidReissueCents!==undefined || data.paymentRef!==undefined)
                ? {paidReissueCents:data.paidReissueCents,paymentRef:data.paymentRef} : undefined);
            const {original,...result}=seller.issue(data.orderRef,data.requestId,options);
            return {...result,file:exportLicense(data.orderRef,result.licenseId)};
        }
        if(action==="export")return {file:exportLicense(data.orderRef,data.licenseId)};
        if(action==="send")return seller.recordSend(data.orderRef,data.licenseId,data.send);
        if(action==="confirm")return seller.confirmBuyer(data.orderRef,data.licenseId);
        return seller.order(data.orderRef);
    } finally {seller.close();}
}
try {process.stdout.write(JSON.stringify(run(),null,2)+"\n");}
catch(error) {process.stderr.write(error.message+"\n");process.exitCode=1;}
