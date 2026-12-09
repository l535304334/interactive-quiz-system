"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const {execFileSync} = require("node:child_process");
const {issueForCandidate,policy} = require("./license-candidate.cjs");

const root = path.resolve(__dirname,"..");
const folder = path.join(root,"local-signing");
const filename = path.join(folder,"android-license-candidate.dpapi");
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const apkSigner = "Signer #1 certificate SHA-256 digest: 40bb12bdc9ef3f9af6b868fa8da4fcc60010fea1f2aeac9530d734b4e24c1633";

const protectScript = [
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
        return execFileSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-Command",protectScript],
            {input:action+encoded,encoding:"utf8",windowsHide:true,timeout:10000}).trim();
    } catch {
        throw Error("ANDROID_TEST_KEY_PROTECTION_FAILED");
    }
}

function testKey(create=false) {
    const location = fs.lstatSync(folder,{throwIfNoEntry:false});
    if (location && !location.isDirectory()) throw Error("ANDROID_TEST_KEY_DIRECTORY");
    let keyFile = fs.lstatSync(filename,{throwIfNoEntry:false});
    if (!keyFile && create) {
        fs.mkdirSync(folder,{recursive:true});
        if (!fs.lstatSync(folder).isDirectory()) throw Error("ANDROID_TEST_KEY_DIRECTORY");
        const {privateKey} = crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
        const encoded = privateKey.export({type:"pkcs8",format:"der"}).toString("base64");
        const temporary = filename+"."+crypto.randomUUID()+".pending";
        fs.writeFileSync(temporary,dpapi("P",encoded),{flag:"wx",mode:0o600,flush:true});
        try {
            try {fs.linkSync(temporary,filename);}
            catch(error) {if(error.code!=="EEXIST")throw error;}
        } finally {fs.unlinkSync(temporary);}
        keyFile = fs.lstatSync(filename,{throwIfNoEntry:false});
    }
    if (!keyFile?.isFile() || keyFile.size<1 || keyFile.size>16384) throw Error("ANDROID_TEST_KEY_UNAVAILABLE");
    const encoded = dpapi("U",fs.readFileSync(filename,"utf8"));
    return crypto.createPrivateKey({type:"pkcs8",format:"der",key:Buffer.from(encoded,"base64")});
}

function verifiedCore(apkName,publicKey) {
    const internalMatch = /^Tiku-Android-Internal-(r[1-9][0-9]*)\.apk$/.exec(apkName);
    const candMatch = /^Tiku-Android-(License|Capacity)-Candidate-(r[1-9][0-9]*)\.apk$/.exec(apkName);
    if (!internalMatch && !candMatch) throw Error("ANDROID_TEST_APK_NAME");
    const isInternal = Boolean(internalMatch);
    const variant = isInternal ? "capacity-upgrade" : candMatch[1].toLowerCase();
    const version = isInternal ? internalMatch[1] : candMatch[2];
    const appId = isInternal ? "local.tiku.internal" : "local.tiku.internal." + variant + "candidate";
    const apk = path.join(root, isInternal ? "deliverables" : "out", apkName);
    const evidence = path.join(root, "evidence", isInternal ? "apk-verify-capacity-upgrade-" + version + ".json" : "apk-verify-" + variant + "-candidate-" + version + ".json");
    const report = readJson(evidence,"ANDROID_TEST_REPORT_FORMAT");
    const bytes = fs.readFileSync(apk);
    if (report.applicationId!==appId || report.signatureV3!==true ||
        report.apkSha256!==sha(bytes)) throw Error("ANDROID_TEST_APK_NOT_VERIFIED");
    const check = fs.mkdtempSync(path.join(os.tmpdir(),"tiku-android-issuer-check-"));
    const snapshot = path.join(check,apkName);
    try {
        fs.writeFileSync(snapshot,bytes,{flag:"wx"});
        const options = {cwd:root,windowsHide:true,timeout:15000,maxBuffer:4*1024*1024,stdio:["ignore","pipe","pipe"]};
        let observed;
        const flag = isInternal ? "--capacity-upgrade" : "--" + variant + "-candidate";
        try {
            observed = JSON.parse(execFileSync("python",["tests/verify-apk.py",snapshot,version,flag,"--read-only"],options));
        } catch {
            throw Error("ANDROID_TEST_APK_NOT_VERIFIED");
        }
        if (observed.applicationId!==appId || observed.apkSha256!==report.apkSha256 || observed.coreSha256!==report.coreSha256 ||
            observed.signer.length!==1 || observed.signer[0]!==apkSigner) throw Error("ANDROID_TEST_APK_NOT_VERIFIED");
        const core = execFileSync("python",["-c",
            "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); sys.stdout.buffer.write(z.read('assets/core.html'))",snapshot],options);
        if (report.coreSha256!==sha(core) || !core.includes("TIKU-ANDROID-V1-INTERNAL-LICENSE") ||
            !core.includes(JSON.stringify(publicKey.x)))
            throw Error("ANDROID_TEST_CORE_OR_TRUST_MISMATCH");
    } finally {
        if(fs.existsSync(snapshot))fs.unlinkSync(snapshot);
        fs.rmdirSync(check);
    }
    return report.coreSha256;
}

function readJson(file,code) {
    const text = fs.readFileSync(file,"utf8");
    try { return JSON.parse(text); }
    catch { throw Error(code); }
}

function run(args) {
    const [action,apkName,requestFile,licenseFile] = args;
    if (action==="public" && args.length===1)
        return JSON.stringify(crypto.createPublicKey(testKey(true)).export({format:"jwk"}));
    if (action!=="issue" || args.length!==4)
        throw Error("Usage: public | issue Tiku-Android-<License|Capacity>-Candidate-rN.apk REQUEST.json LICENSE.json");
    const input = fs.lstatSync(requestFile);
    if (!input.isFile() || input.size<1 || input.size>16384) throw Error("ANDROID_TEST_REQUEST_FILE");
    const request = readJson(requestFile,"ANDROID_TEST_REQUEST_FORMAT");
    const key = testKey();
    const publicKey = crypto.createPublicKey(key).export({format:"jwk"});
    const artifact = verifiedCore(apkName,publicKey);
    fs.writeFileSync(licenseFile,issueForCandidate(request,artifact,key),{flag:"wx"});
    return JSON.stringify({file:path.resolve(licenseFile),scope:"ANDROID-INTERNAL-TEST"});
}

if (require.main===module) {
    try {process.stdout.write(run(process.argv.slice(2)));}
    catch(error) {process.stderr.write(error.message+"\n");process.exitCode=1;}
}

module.exports = {testKey};
