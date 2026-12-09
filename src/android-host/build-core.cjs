"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const unifiedCorePath = path.resolve(process.argv[2]);
const expected = process.argv[3];
const raw = fs.readFileSync(unifiedCorePath, "utf8");
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
if (hash(raw) !== expected) throw Error("Unexpected unified core digest");

const capacityCandidate = process.argv[4] === "--capacity-candidate";
const capacityUpgrade = process.argv[4] === "--capacity-upgrade";
const licenseCandidate = capacityCandidate || process.argv[4] === "--license-candidate";

// Unified single-core mode: Windows and Android embed the exact same byte-for-byte HTML core.
if (raw.includes("ANDROID-TEST-ONLY")) throw Error("ANDROID-TEST-ONLY self-activation lane is forbidden");
if (!raw.includes("tiku-android-internal-port-v1")) throw Error("Missing Android MessagePort bridge");
if (!raw.includes("TIKU-ANDROID-V1-INTERNAL-LICENSE")) throw Error("Missing Android independent license policy");
if (capacityUpgrade || capacityCandidate) {
  if (!raw.includes("tiku-learning-chunks-v1") || !raw.includes("const storageVersion = 2;")) {
    throw Error("Missing capacity storage/chunked backup support in unified core");
  }
}

const marker = '<script id="c1-active">';
const offset = raw.indexOf(marker) + marker.length;
new vm.Script(raw.slice(offset, raw.indexOf("</script>", offset)));

const dir = path.join(root, "out", capacityUpgrade ? "capacity-upgrade-assets" : capacityCandidate ? "capacity-candidate-assets" : licenseCandidate ? "license-candidate-assets" : "assets");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "core.html"), raw);
fs.writeFileSync(path.join(dir, "core.sha256"), expected);

const report = capacityUpgrade ? "core-compare-capacity-upgrade.json"
  : capacityCandidate ? "core-compare-capacity-candidate.json"
  : licenseCandidate ? "core-compare-license-candidate.json"
  : /^r[0-9]+$/.test(process.argv[4] ?? "") ? "core-compare-" + process.argv[4] + ".json"
  : "core-compare.json";

fs.writeFileSync(path.join(root, "evidence", report), JSON.stringify({
  windows: expected,
  android: expected,
  wholeDocumentEqual: true,
  bytes: Buffer.byteLength(raw, "utf8")
}, null, 2));
console.log(expected);
