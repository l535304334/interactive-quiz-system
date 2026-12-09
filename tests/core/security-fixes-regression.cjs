"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { buildOrderRehearsalCore } = require("../../seller-step7/source/order-rehearsal-core.cjs");

const corePath = path.resolve(process.argv[2]);
const html = fs.readFileSync(corePath, "utf8");
const marker = '<script id="c1-active">';
const start = html.indexOf(marker) + marker.length;
const script = html.slice(start, html.indexOf("</script>", start));
const end = script.lastIndexOf("})();");

const ctx = vm.createContext({
  document: { querySelector: () => ({ addEventListener() {}, dataset: {}, textContent: "" }) },
  addEventListener() {},
  TextEncoder, TextDecoder, File, structuredClone,
  crypto: crypto.webcrypto, console,
  btoa: s => Buffer.from(s, "binary").toString("base64"),
  atob: s => Buffer.from(s, "base64").toString("binary")
});
const exportNames = "textAnswer, snapshotCounts, questionKey, validateInternalBackupPacket, packInternalBackup, emptyLearningLedger, learningCommand, evolveLearning, projectLearning, learningTime, verifyWindowsLicense, internalHash, serial";
vm.runInContext(script.slice(0, end) + "globalThis.secTest={" + exportNames + "};\n" + script.slice(end), ctx);
const api = ctx.secTest;

(async () => {
  // 1. M-01 ReDoS fix: 80+ byte adversarial input must finish in < 50ms
  const t0 = performance.now();
  const bad = api.textAnswer("A ".repeat(40) + "!");
  const elapsed = performance.now() - t0;
  assert.equal(bad, null);
  assert.ok(elapsed < 50, "textAnswer ReDoS regression: took " + elapsed + "ms");
  assert.deepEqual(structuredClone(api.textAnswer("A")), { kind: "single", answer: "A" });
  assert.deepEqual(structuredClone(api.textAnswer("A, B、C | D")), { kind: "multiple", answer: ["A", "B", "C", "D"] });
  assert.deepEqual(structuredClone(api.textAnswer("AB")), { kind: "multiple", answer: ["A", "B"] });
  assert.equal(api.textAnswer("A,,B"), null);
  assert.equal(api.textAnswer("A B A"), null);

  // 2. M-04 snapshotCounts filters retired favorites
  const q1 = { sourceId: "s1", source: "甲", questionId: "1", revisionId: "r1", kind: "single", prompt: "题1", options: ["A", "B"], optionLabels: { A: "一", B: "二" }, answer: "A" };
  const q2 = { sourceId: "s2", source: "乙", questionId: "1", revisionId: "r2", kind: "single", prompt: "题2", options: ["A", "B"], optionLabels: { A: "一", B: "二" }, answer: "B" };
  const retiredCatalog = { timeZone: "Asia/Singapore", questions: [q2], retiredQuestions: [q1] };
  const proj = api.projectLearning(retiredCatalog, api.emptyLearningLedger());
  const counts = api.snapshotCounts({
    catalog: retiredCatalog,
    ledger: api.emptyLearningLedger(),
    projection: proj,
    favorites: [api.questionKey(q1), api.questionKey(q2)]
  });
  assert.equal(counts.questions, 1);
  assert.equal(counts.favorites, 1, "snapshotCounts must exclude retired question favorites");

  // 3. H-01 MAX_SAFE_INTEGER backup sequence DoS must be rejected
  const catalog = { timeZone: "Asia/Singapore", questions: [q1] };
  const cmd = api.learningCommand({ commandId: "C-1", eventId: "E-1", type: "practice", question: q1, input: "A" }, "internal-practice");
  const time = api.learningTime(Date.parse("2026-12-09T08:00:00+08:00"), "Asia/Singapore");
  const reqHash = await api.internalHash(api.serial(["c3-learning-rules-v1", "InternalWorkspace", cmd]));
  const maxSeq = Number.MAX_SAFE_INTEGER;
  const evolved = api.evolveLearning(catalog, api.emptyLearningLedger(), cmd, {
    workspace: "InternalWorkspace", epoch: 1, sequence: maxSeq, time, requestHash: reqHash
  });
  const root = { id: "R-1", seal: { hash: "a".repeat(64), length: 100 } };
  const binding = { practiceCommand: cmd, previousSequence: maxSeq - 1, requestHash: reqHash, sequence: maxSeq, time };
  const digest = await api.internalHash(api.serial(["learning", root, binding]));
  const forgedReceipt = { commandId: "C-1", digest, epoch: 1, learning: binding, outcome: "success", revision: 1, root };
  const forgedData = { learning: { catalog, favorites: [], ledger: evolved.ledger, projection: evolved.projection, version: 1 }, receipts: [forgedReceipt] };
  const forgedPack = { schemaVersion: 1, kind: "tiku-internal-learning", data: forgedData, digest: await api.internalHash(api.serial(forgedData)) };
  await assert.rejects(() => api.validateInternalBackupPacket(forgedPack), /备份/);

  // 4. Low: extra unwhitelisted field on receipt must be rejected
  const normalEvolved = api.evolveLearning(catalog, api.emptyLearningLedger(), cmd, {
    workspace: "InternalWorkspace", epoch: 1, sequence: 1, time, requestHash: reqHash
  });
  const normalBinding = { practiceCommand: cmd, previousSequence: 0, requestHash: reqHash, sequence: 1, time };
  const normalDigest = await api.internalHash(api.serial(["learning", root, normalBinding]));
  const extraReceipt = { commandId: "C-1", digest: normalDigest, epoch: 1, learning: normalBinding, outcome: "success", revision: 1, root, extraField: "injected" };
  const extraData = { learning: { catalog, favorites: [], ledger: normalEvolved.ledger, projection: normalEvolved.projection, version: 1 }, receipts: [extraReceipt] };
  const extraPack = { schemaVersion: 1, kind: "tiku-internal-learning", data: extraData, digest: await api.internalHash(api.serial(extraData)) };
  await assert.rejects(() => api.validateInternalBackupPacket(extraPack), /备份/);

  // 5. H-02: Rehearsal core accepts U-10 paid reissue (reissueIndex = "3")
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pubJwk = publicKey.export({ format: "jwk" });
  const rehearsalHtml = buildOrderRehearsalCore(html, pubJwk, "windows");
  const rStart = rehearsalHtml.indexOf(marker) + marker.length;
  const rScript = rehearsalHtml.slice(rStart, rehearsalHtml.indexOf("</script>", rStart));
  const rEnd = rScript.lastIndexOf("})();");
  const rCtx = vm.createContext({
    document: { querySelector: () => ({ addEventListener() {} }) },
    addEventListener() {},
    TextEncoder, TextDecoder, File, structuredClone, crypto: crypto.webcrypto, console,
    btoa: s => Buffer.from(s, "binary").toString("base64"),
    atob: s => Buffer.from(s, "base64").toString("binary")
  });
  vm.runInContext(rScript.slice(0, rEnd) + "globalThis.rVerify={verifyWindowsLicense,releaseWindows,windowsTrust};\n" + rScript.slice(rEnd), rCtx);
  const envHash = "b".repeat(64);
  const licObj = {
    entitledProductVersion: "1.0.0", envKeyHash: envHash, issueKind: "reissue",
    issuedAt: String(Math.floor(Date.now() / 1000)),
    licenseId: "simulation-" + crypto.randomUUID(), orderRef: "SIM-U10-CHECK",
    platform: "windows", productId: "tiku-v1-order-simulation",
    purpose: "seller-order-simulation", reissueIndex: "3", sku: "dual"
  };
  const payloadBuf = Buffer.from(JSON.stringify(licObj));
  const domain = "TIKU-ORDER-SIMULATION-WINDOWS-LICENSE";
  const keyId = "order-simulation-windows";
  const sig = crypto.sign("sha256", Buffer.concat([Buffer.from(domain + "\n1\n" + keyId + "\n"), payloadBuf]), { key: privateKey, dsaEncoding: "ieee-p1363" });
  const envBytes = vm.runInContext("new Uint8Array(" + JSON.stringify([...Buffer.from(JSON.stringify({
    keyId, payloadBase64url: payloadBuf.toString("base64url"),
    signatureBase64url: sig.toString("base64url"), version: "1"
  }))]) + ")", rCtx);
  const verified = await rCtx.rVerify.verifyWindowsLicense(envBytes, rCtx.rVerify.windowsTrust, {
    ...rCtx.rVerify.releaseWindows, platform: "windows", environment: envHash
  });
  assert.equal(verified.issueKind, "reissue");
  assert.equal(verified.reissueIndex, "3");

  console.log(JSON.stringify({
    result: "PASS",
    checks: [
      "M01_ReDoS_Linear_" + elapsed.toFixed(2) + "ms",
      "M04_SnapshotCounts_ActiveFavoritesOnly",
      "H01_MaxSafeInteger_Sequence_Rejected",
      "L02_Receipt_ExtraField_Rejected",
      "H02_U10_PaidReissue_Index3_Accepted"
    ]
  }));
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
