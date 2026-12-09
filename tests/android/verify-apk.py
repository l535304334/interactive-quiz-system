import hashlib
import json
import pathlib
import re
import subprocess
import sys
import zipfile

def require(condition, reason):
    if not condition:
        raise SystemExit(reason)

root = pathlib.Path(__file__).resolve().parents[1]
apk = pathlib.Path(sys.argv[1])
license_candidate = "--license-candidate" in sys.argv[2:]
capacity_candidate = "--capacity-candidate" in sys.argv[2:]
capacity_upgrade = "--capacity-upgrade" in sys.argv[2:]
require(sum((license_candidate, capacity_candidate, capacity_upgrade)) <= 1, "APK validation expects one variant")
variant = "license" if license_candidate else "capacity" if capacity_candidate else None
read_only = "--read-only" in sys.argv[2:]
match_core = None
if "--match-core" in sys.argv[2:]:
    idx = sys.argv.index("--match-core")
    match_core = pathlib.Path(sys.argv[idx + 1])
tag = sys.argv[2] if len(sys.argv)>2 and re.fullmatch(r"r[0-9]+",sys.argv[2]) else None
app_id = f"local.tiku.internal.{variant}candidate" if variant else "local.tiku.internal"
require(apk.is_file(), "Android APK has not been built")
tools = root / "deps/tools"
raw = subprocess.check_output([str(tools / "aapt.exe"), "dump", "badging", str(apk)], text=True, encoding="utf-8")
package = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)'", raw, re.MULTILINE)
require(package and package[1]==app_id, "APK application ID differs")
if tag:
    require(package[2]==str(int(tag[1:])), "APK versionCode differs")
require("sdkVersion:'31'" in raw.splitlines(), "APK minSdk differs")
require("targetSdkVersion:'32'" in raw.splitlines(), "APK targetSdk differs")
permissions = subprocess.check_output([str(tools / "aapt.exe"), "dump", "permissions", str(apk)], text=True)
require("uses-permission" not in permissions, "APK contains declared permissions")
manifest = subprocess.check_output(
    [str(tools / "aapt.exe"), "dump", "xmltree", str(apk), "AndroidManifest.xml"], text=True, encoding="utf-8")
flag = re.findall(r'android:name\([^)]*\)="local\.tiku\.internal\.CAPACITY_BACKUP".*\n[^\S\n]*A: android:value\([^)]*\)=\(type 0x12\)0xffffffff', manifest)
require(len(flag)==int(capacity_upgrade) and manifest.count('="local.tiku.internal.CAPACITY_BACKUP"')==int(capacity_upgrade),
        "APK native capacity flag differs")
signed = subprocess.check_output(["java", "-jar", str(tools / "lib/apksigner.jar"), "verify", "--verbose", "--print-certs", str(apk)], text=True)
require("Verified using v3 scheme (APK Signature Scheme v3): true" in signed.splitlines(), "APK v3 signature could not be verified")
signers = [line for line in signed.splitlines() if "certificate SHA-256 digest" in line]
if capacity_upgrade:
    require(signers == ["Signer #1 certificate SHA-256 digest: "
                        "40bb12bdc9ef3f9af6b868fa8da4fcc60010fea1f2aeac9530d734b4e24c1633"],
            "APK cannot upgrade the original Android internal signing lineage")
with zipfile.ZipFile(apk) as archive:
    entries = archive.namelist()
    allowed = {"AndroidManifest.xml", "resources.arsc", "classes.dex", "assets/core.html", "assets/core.sha256",
               "res/xml/data_extraction_rules.xml",
               "META-INF/TIKU-AND.SF", "META-INF/TIKU-AND.RSA", "META-INF/MANIFEST.MF"}
    require(len(entries)==len(allowed) and set(entries)==allowed, "APK entries differ from the allowlist")
    require(archive.testzip() is None, "APK entries failed CRC")
    dex = archive.read("classes.dex")
    require(dex.startswith(b"dex\n") and b"local/tiku/internal/TikuActivity" in dex, "APK entry point missing")
    core = archive.read("assets/core.html")
    core_digest = hashlib.sha256(core).hexdigest()
    require(core_digest == archive.read("assets/core.sha256").decode().strip(), "APK core digest differs")
    assets = "capacity-upgrade-assets" if capacity_upgrade else f"{variant}-candidate-assets" if variant else "assets"
    if not read_only:
        require(core == (root / "out" / assets / "core.html").read_bytes(), "APK core differs from build input")
    require(b"tiku-android-internal-port-v1" in core, "APK Android bridge missing")
    require(b"c4bFixture" not in core and b"ANDROID-TEST-ONLY" not in core, "APK contains forbidden test-only or QA lane")
    require(b"TIKU-ANDROID-V1-INTERNAL-LICENSE" in core, "APK Android independent license policy missing")
    if match_core is not None:
        win_core = match_core.read_bytes()
        require(core == win_core, "APK core HTML is not byte-for-byte identical to Windows core HTML")
    if variant:
        require(app_id.encode("ascii") in dex, "APK candidate identity gate missing")
    if capacity_candidate or capacity_upgrade:
        require(b"tiku-learning-chunks-v1" in core and b"backup-start" in core and
                b"local/tiku/internal/BackupUpload" in dex and b"backup-finish" in dex,
                "APK capacity bridge missing")
    if capacity_upgrade:
        require(b"const storageVersion = 2;" in core, "APK upgrade missing storageVersion=2")
proof = {"apk":str(apk.resolve()),"apkSha256":hashlib.sha256(apk.read_bytes()).hexdigest(),"apkBytes":apk.stat().st_size,
         "coreSha256":core_digest,"minSdk":31,"targetSdk":32,"signatureV3":True,
         "signer":signers,
         "permissions":[],"phoneStatus":"NOT_TESTED","applicationId":package[1],"versionCode":int(package[2]),
         "capacityUpgrade":capacity_upgrade,"entries":sorted(entries)}
if not read_only:
    prefix = "apk-verify-capacity-upgrade" if capacity_upgrade else f"apk-verify-{variant}-candidate" if variant else "apk-verify"
    report = prefix + (f"-{tag}" if tag else "") + ".json"
    (root / "evidence" / report).write_text(json.dumps(proof, indent=2), encoding="utf-8")
print(json.dumps(proof))
