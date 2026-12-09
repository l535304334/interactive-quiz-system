import argparse
import base64
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument("--version-code",type=int,required=True)
parser.add_argument("--verify-build",action="store_true")
variants=parser.add_mutually_exclusive_group()
variants.add_argument("--license-candidate",action="store_true")
variants.add_argument("--capacity-candidate",action="store_true")
variants.add_argument("--capacity-upgrade",action="store_true")
args=parser.parse_args()
if not (1 <= args.version_code <= 2147483647):
    parser.error("Android versionCode out of range")
if (args.license_candidate or args.capacity_candidate or args.capacity_upgrade) and not args.verify_build:
    parser.error("A candidate may only be written to the verification output")
variant = "license" if args.license_candidate else "capacity" if args.capacity_candidate else None
label = f"Tiku-Android-{variant.title()}-Candidate" if variant else "Tiku-Android-Internal"
result=(root/"out" if args.verify_build else root/"deliverables")/f"{label}-r{args.version_code}.apk"
if result.exists():
    raise FileExistsError(result)
trusted_signer=root/"local-signing"/"internal-signer.dpapi.json"
if args.capacity_upgrade and not trusted_signer.is_file():
    raise FileNotFoundError("The original Android internal signing material is required for an upgrade")
assets=root/"out"/("capacity-upgrade-assets" if args.capacity_upgrade else f"{variant}-candidate-assets" if variant else "assets")
asset_files=list(assets.iterdir())
if {item.name for item in asset_files}!={"core.html","core.sha256"} or any(
        not item.is_file() or item.is_symlink() for item in asset_files):
    raise ValueError("Android build assets differ from the allowlist")
if variant:
    candidate_core = (assets/"core.html").read_bytes()
    if (b"TIKU-ANDROID-V1-INTERNAL-LICENSE-CANDIDATE" not in candidate_core or
            b"ANDROID-TEST-ONLY" in candidate_core or
            (b"tiku-learning-chunks-v1" in candidate_core) != args.capacity_candidate):
        raise ValueError("Wrong Android candidate core")
if args.capacity_upgrade:
    upgrade_core = (assets/"core.html").read_bytes()
    if (b"ANDROID-TEST-ONLY" in upgrade_core or b"const storageVersion = 2;" not in upgrade_core or
            b"tiku-learning-chunks-v1" not in upgrade_core or b"TIKU-ANDROID-V1-INTERNAL-LICENSE" not in upgrade_core):
        raise ValueError("Wrong Android unified capacity upgrade core")
tools=root/"deps/tools"
platform=root/"deps/platform/android.jar"
build=root/"out"/("compile-"+str(time.time_ns()))
classes=build/"classes"
test_classes=build/"test-classes"
classes.mkdir(parents=True)
test_classes.mkdir()

def tool(*command, **opts):
    subprocess.run([str(item) for item in command],cwd=root,check=True,**opts)


PS = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$inputText = [Console]::In.ReadToEnd()
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($inputText.StartsWith('protect:')) {
    $raw = [Text.Encoding]::UTF8.GetBytes($inputText.Substring(8))
    $protected = [Security.Cryptography.ProtectedData]::Protect($raw,$null,$scope)
    [Console]::Write([Convert]::ToBase64String($protected))
} elseif ($inputText.StartsWith('unprotect:')) {
    $protected = [Convert]::FromBase64String($inputText.Substring(10))
    $raw = [Security.Cryptography.ProtectedData]::Unprotect($protected,$null,$scope)
    [Console]::Write([Text.Encoding]::UTF8.GetString($raw))
} else { throw 'Unsupported signing-secret operation' }
"""

def protect_secret(value, mode):
    completed = subprocess.run(["powershell.exe","-NoLogo","-NoProfile","-NonInteractive","-Command",PS],
        input=mode+":"+value,text=True,capture_output=True,check=True)
    return completed.stdout

def signer(secret_dir):
    directory=trusted_signer.parent
    directory.mkdir(exist_ok=True)
    trusted=trusted_signer
    if not trusted.is_file():
        if args.capacity_upgrade:
            raise FileNotFoundError("The original Android internal signing material is required for an upgrade")
        password=secrets.token_urlsafe(32)
        created=secret_dir/"bootstrap-test-only.p12"
        env=dict(os.environ,TIKU_ANDROID_INTERNAL_APK_PASS=password)
        tool("keytool","-genkeypair","-alias","tiku-android-internal-test-only","-keyalg","RSA","-keysize","2048",
            "-validity","365","-dname","CN=Tiku Android Internal Test Only","-storetype","PKCS12",
            "-keystore",created,"-storepass:env","TIKU_ANDROID_INTERNAL_APK_PASS",env=env)
        stage=secret_dir/"bootstrap-test-only.dpapi.json"
        with stage.open("x",encoding="utf-8") as stream:
            json.dump({"password":protect_secret(password,"protect"),"pkcs12":base64.b64encode(created.read_bytes()).decode("ascii")},stream)
            stream.flush()
            os.fsync(stream.fileno())
        try:
            os.link(stage,trusted)
        except FileExistsError:
            pass
    merged=json.loads(trusted.read_text(encoding="utf-8"))
    password=protect_secret(merged["password"],"unprotect")
    key=secret_dir/"apk-test-only.p12"
    key.write_bytes(base64.b64decode(merged["pkcs12"],validate=True))
    return key,dict(os.environ,TIKU_ANDROID_INTERNAL_APK_PASS=password)

tool("javac","--release","8","-encoding","UTF-8","-classpath",platform,"-d",classes,"source/TikuActivity.java","source/BackupUpload.java")
tool("javac","--release","8","-encoding","UTF-8","-classpath",f"{platform};{classes}","-d",test_classes,"tests/SignatureTest.java")
tool("java","-classpath",f"{platform};{classes};{test_classes}","local.tiku.internal.SignatureTest")
if args.capacity_candidate or args.capacity_upgrade:
    tool("javac","--release","8","-encoding","UTF-8","-classpath",classes,"-d",test_classes,"tests/BackupUploadTest.java")
    tool("java","-classpath",f"{classes};{test_classes}","local.tiku.internal.BackupUploadTest")
compiled=build/"classes.jar"
tool("jar","--create","--file",compiled,"-C",classes,".")
dex=build/"dex"
dex.mkdir()
tool("java","-cp",tools/"lib/d8.jar","com.android.tools.r8.D8",
    "--min-api","31","--lib",platform,"--output",dex,compiled)
apk=build/"unsigned.apk"
android_ns="http://schemas.android.com/apk/res/android"
ET.register_namespace("android",android_ns)
manifest=ET.parse(root/"source/AndroidManifest.xml")
manifest.getroot().set(f"{{{android_ns}}}versionCode",str(args.version_code))
if variant:
    manifest.getroot().set("package",f"local.tiku.internal.{variant}candidate")
    app=manifest.find("application")
    app.set(f"{{{android_ns}}}label","题库独立许可候选" if args.license_candidate else "题库独立容量候选")
    app.find("activity").set(f"{{{android_ns}}}name","local.tiku.internal.TikuActivity")
if args.capacity_upgrade:
    ET.SubElement(manifest.find("application"),"meta-data",{
        f"{{{android_ns}}}name":"local.tiku.internal.CAPACITY_BACKUP",
        f"{{{android_ns}}}value":"true"
    })
generated_manifest=build/"AndroidManifest.xml"
manifest.write(generated_manifest,encoding="utf-8",xml_declaration=True)
res_zip=build/"res.zip"
tool(tools/"aapt2.exe","compile","--dir",root/"source/res","-o",res_zip)
tool(tools/"aapt2.exe","link","--manifest",generated_manifest,"-I",platform,"-R",res_zip,"-A",assets,"-o",apk)
with ZipFile(apk,"a",compression=ZIP_DEFLATED) as package:
    package.write(dex/"classes.dex","classes.dex")
aligned=build/"aligned.apk"
tool(tools/"zipalign.exe","-p","4",apk,aligned)
tool(tools/"zipalign.exe","-c","-p","4",aligned)
sign_output=build/"signed-upgrade.apk" if args.capacity_upgrade else result
with tempfile.TemporaryDirectory(prefix="tiku-apk-sign-") as secret_tmp:
    key,env=signer(Path(secret_tmp))
    tool("java","-jar",tools/"lib/apksigner.jar","sign","--ks",key,"--ks-key-alias","tiku-android-internal-test-only",
        "--ks-pass","env:TIKU_ANDROID_INTERNAL_APK_PASS","--v4-signing-enabled","false","--out",sign_output,aligned,env=env)
if args.capacity_upgrade:
    tool(sys.executable,"tests/verify-apk.py",sign_output,f"r{args.version_code}","--capacity-upgrade","--read-only",
        stdout=subprocess.DEVNULL)
    os.link(sign_output,result)
print(json.dumps({"build":str(build),"apk":str(result)}))
