"use strict";

const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {adaptCapacity,adaptWindowsCapacityHost}=require("./capacity-scale.cjs");
const original=path.join(__dirname,"Host");

function buildHost(directory,core,program=fs.readFileSync(path.join(original,"Program.cs"),"utf8")) {
    fs.mkdirSync(directory);
    for(const name of ["Host.csproj","lib"])
        fs.cpSync(path.join(original,name),path.join(directory,name),{recursive:true});
    const artifact=crypto.createHash("sha256").update(core).digest("hex");
    fs.writeFileSync(path.join(directory,"Program.cs"),program);
    fs.writeFileSync(path.join(directory,"Core.TEST-ONLY.html"),core);
    fs.writeFileSync(path.join(directory,"core.sha256"),artifact);
    const localSources=path.join(directory,"offline-sources");
    fs.mkdirSync(localSources);
    const bin=path.join(directory,"bin-test");
    execFileSync("dotnet",["build","Host.csproj","--configuration","Release","--output",bin,
        "-p:Deterministic=true","-p:RestoreSources="+localSources],{cwd:directory,windowsHide:true,stdio:"inherit",timeout:60000});
    return {artifact,exe:path.join(bin,"TikuInternal.exe")};
}

function buildUpgradeHost(directory,baseCore) {
    const program=fs.readFileSync(path.join(original,"Program.cs"),"utf8");
    return buildHost(directory,adaptCapacity(baseCore,{releaseUpgrade:true}),
        adaptWindowsCapacityHost(program,{preserveProfile:true}));
}

if(require.main===module) {
    const [input,expected,output]=process.argv.slice(2);
    const baseCore=fs.readFileSync(input,"utf8");
    if(crypto.createHash("sha256").update(baseCore).digest("hex")!==expected)throw Error("Unexpected Windows base core");
    console.log(JSON.stringify(buildUpgradeHost(path.resolve(output),baseCore)));
}

module.exports={buildHost,buildUpgradeHost};
