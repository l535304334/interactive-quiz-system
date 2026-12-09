"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const input = name => fs.readFileSync(path.join(__dirname, name), "utf8");
function replace(text, before, after) {
    if (text.split(before).length !== 2) throw Error("Unexpected commercial baseline anchor: " + before.slice(0,100));
    return text.replace(before, () => after);
}

function loadDefaultAndroidPublicKey() {
    try {
        const toolPath = path.resolve(__dirname, "..", "android-host", "license-candidate-tool.cjs");
        if (!fs.existsSync(toolPath)) return null;
        const { testKey } = require(toolPath);
        return crypto.createPublicKey(testKey(true)).export({ format: "jwk" });
    } catch {
        return null;
    }
}

function buildCore(publicKey, androidPublicKey = loadDefaultAndroidPublicKey()) {
    let html = input("C4-B.html").replaceAll("\r\n","\n");
    const edit = (before,after) => { html = replace(html,before,after); };
    edit("刷题系统 · 商业候选 C4-B","题库 · 跨平台内部测试版");
    edit("<h1>刷题系统</h1>\n<p>工作区已锁定。</p>",`<h1>题库内部测试版</h1>
<p>请选择本机这个工作区的测试许可。</p>`);
    edit('<button data-action="activate">激活</button>',`<button data-action="activate">激活</button>
<button data-action="activation-request" type="button">导出测试申请</button>`);
    edit("<h1>普通练习</h1>",`<h1>普通练习</h1>
<p id="internal-counts"></p>
<details open>
<summary>题库与备份</summary>
<label for="internal-import">导入单选题 JSON</label>
<input id="internal-import" type="file" accept=".json,application/json" disabled>
<button id="internal-import-confirm" type="button" hidden>确认导入</button>
<label for="internal-restore">选择要恢复的学习备份</label>
<input id="internal-restore" type="file" accept=".json,application/json" disabled>
<button id="internal-restore-confirm" type="button" hidden>确认替换</button>
<button id="internal-restore-cancel" type="button" hidden>取消恢复</button>
<div><button id="internal-export" type="button" disabled>导出学习备份</button></div>
<p id="internal-status" role="status"></p>
</details>`);
    edit('<button data-practice="undo" type="button" disabled>撤销最近一步</button>',
         '<button id="internal-favorite" type="button" aria-pressed="false" disabled>收藏此题</button>\n<button data-practice="undo" type="button" disabled>撤销最近一步</button>');
    edit("body{margin:0;padding:3rem 1.25rem", "body{margin:0;padding:1.2rem 1.25rem");
    edit("#practice-panel [data-practice-status]{min-height:1.5em}",
        "#practice-panel [data-practice-status]{min-height:1.5em}\n#practice-panel select{max-width:100%;font:inherit}\n#practice-panel details{border:1px solid GrayText;border-radius:.6rem;padding:.65rem 1rem;margin-bottom:1rem}\n#internal-status,#c1-result{overflow-wrap:anywhere}");
    edit(`    domain:"TIKU-COMMERCIAL-WINDOWS",purpose:"commercial",productId:"tiku",version:"1.0.0",
    skus:["windows","dual"],keys:[]`, `    domain:"TIKU-COMMERCIAL-WINDOWS-V1-INTERNAL",purpose:"windows-v1-internal",productId:"tiku-v1-internal",version:"1.0.0",
    skus:["windows","dual"],keys:${JSON.stringify([["windows-v1-internal",publicKey]])}`);
    const issuerHash = crypto.createHash("sha256").update(JSON.stringify(publicKey)).digest("hex").slice(0,24);
    const androidIssuerHash = androidPublicKey
        ? crypto.createHash("sha256").update(JSON.stringify(androidPublicKey)).digest("hex").slice(0,24)
        : "0".repeat(24);
    edit('  const windowsTrust = new Map(releaseWindows.keys);\n  const nativeWindows = globalThis.chrome?.webview;',
        `  const windowsTrust = new Map(releaseWindows.keys);
  const releaseAndroid = Object.freeze({
    domain:"TIKU-ANDROID-V1-INTERNAL-LICENSE",purpose:"android-v1-internal",productId:"tiku-android-v1-internal",version:"1.0.0",
    skus:["android","dual"],keys:${JSON.stringify(androidPublicKey ? [["android-v1-internal",androidPublicKey]] : [])}
  });
  const androidTrust = new Map(releaseAndroid.keys);
  const windowsLicenseDbName = ${JSON.stringify("tiku-v1-internal-license-v1-" + issuerHash)};
  const androidLicenseDbName = ${JSON.stringify("tiku-android-internal-license-v1-" + androidIssuerHash)};
  let activePlatform = "windows";
  const currentPolicy = () => activePlatform === "android" ? releaseAndroid : releaseWindows;
  const currentTrust = () => activePlatform === "android" ? androidTrust : windowsTrust;
  const currentLicenseDb = () => activePlatform === "android" ? androidLicenseDbName : windowsLicenseDbName;
  const currentProofPrefix = () => activePlatform === "android" ? "TIKU-ANDROID-V1-INTERNAL-" : "TIKU-WINDOWS-V1-INTERNAL-";
  function compatibleAndroidWebView() {
    return typeof structuredClone === "function" && typeof [].findLast === "function" &&
      typeof [].at === "function" && typeof Object.hasOwn === "function" &&
      typeof indexedDB?.databases === "function" && typeof crypto?.randomUUID === "function" && !!crypto?.subtle;
  }
  const nativeWindows = globalThis.chrome?.webview ?? (() => {
    let port;
    let listener;
    addEventListener("message", event => {
      if (port || !event.isTrusted || event.data !== "tiku-android-internal-port-v1" ||
          event.ports.length !== 1 || location.origin !== "https://tiku-v1-internal.invalid") return;
      activePlatform = "android";
      const lead = document.querySelector("#c1-lock > p");
      if (lead) lead.textContent = "请导出这台设备的测试申请，然后导入对应的 Android 测试许可。";
      const firstStep = document.querySelector("#c1-activation-steps li");
      if (firstStep) firstStep.textContent = "在这台设备上导出测试申请。";
      port = event.ports[0];
      port.onmessage = ({data}) => {
        let message;
        try { message = JSON.parse(data); }
        catch { return; }
        listener?.({data:message});
      };
    });
    return {
      addEventListener(type, handler) { if (type === "message") listener = handler; },
      postMessage(message) {
        if (!port) reject("BRIDGE_UNAVAILABLE");
        port.postMessage(serial(message));
      }
    };
  })();`);
    edit('license.platform!=="windows"','license.platform!==(expected.platform||"windows")');
    edit('  function windowsLicenseState(mode, bytes) {\n    return new Promise((resolve,rejectState)=>{\n      const open=indexedDB.open("tiku-c4b-license-v1",1);',
        '  function windowsLicenseState(mode, bytes, original) {\n    return new Promise((resolve,rejectState)=>{\n      const open=indexedDB.open(currentLicenseDb(),1);');
    edit('              if(read.result===undefined)store.add(bytes,"original");\n              else if(read.result!==bytes)tx.abort();',
        '              if(read.result===bytes)return;\n              if(activePlatform==="android"){if(read.result!==original){tx.abort();return;}store.put(bytes,"original");}\n              else if(read.result===undefined)store.add(bytes,"original");\n              else tx.abort();');
    edit('"TIKU-WINDOWS-TEST-ONLY-"+purpose','currentProofPrefix()+purpose');
    edit('    "LICENSE_STATE","HOST_SESSION_ENDED","READ_FAILED"]);',
        '    "LICENSE_STATE","HOST_SESSION_ENDED","READ_FAILED","IDENTITY_MISSING"]);');
    edit('      const timer=setTimeout(()=>{\n        windowsCalls.delete(requestId);\n        endWindowsSession("unconfirmed",true);\n        rejectCall(new Error("BRIDGE_UNAVAILABLE"));\n        display("BRIDGE_UNAVAILABLE","宿主连接不可确认，工作区保持锁定。");\n      },1500);',
        '      const timeoutMs = activePlatform==="android" ? (method==="save-local-json" ? 90000 : 4000) : (method==="save-local-json" ? 30000 : 1500);\n      const timer=(activePlatform==="android" && method==="backup-finish") ? undefined : setTimeout(()=>{\n        windowsCalls.delete(requestId);\n        endWindowsSession("unconfirmed",true);\n        rejectCall(new Error("BRIDGE_UNAVAILABLE"));\n        display("BRIDGE_UNAVAILABLE","宿主连接不可确认，工作区保持锁定。");\n      },timeoutMs);');
    edit('    if(!windowsTrust.size)reject("TRUST_UNAVAILABLE");','    const activeTrust=currentTrust();\n    const activePolicy=currentPolicy();\n    if(!activeTrust.size)reject("TRUST_UNAVAILABLE");');
    edit('      const license=await verifyWindowsLicense(bytes,windowsTrust,{...releaseWindows,environment:env.sha256});',
        '      const license=await verifyWindowsLicense(bytes,activeTrust,{...activePolicy,platform:activePlatform,environment:env.sha256});');
    edit('        if(persist)await windowsLicenseState("readwrite",encoded);',
        '        if(persist) {\n          if(activePlatform==="android") {\n            const original=await windowsLicenseState("readonly");\n            if(original!==undefined && original!==encoded) {\n              const validForThis=await verifyWindowsLicense(fromBase64(original),activeTrust,{...activePolicy,platform:"android",environment:env.sha256})\n                .then(()=>true,err=>{if(err?.message!=="BAD_BINDING")throw err;return false;});\n              if(validForThis)reject("LICENSE_STATE");\n            }\n            check();\n            await windowsLicenseState("readwrite",encoded,original);\n          } else await windowsLicenseState("readwrite",encoded);\n        }');
    edit('    if(msg?.hello===true && msg.v===1 && !windowsHost && location.protocol==="https:" &&',
        '    if (activePlatform==="android" && msg?.hello === true && !compatibleAndroidWebView()) {\n      document.querySelector(\'[data-action="activation-request"]\').disabled = true;\n      display("WEBVIEW_UNSUPPORTED","当前 WebView 缺少内核所需能力。请更新 Android System WebView 后重试。");\n      return;\n    }\n    if(msg?.hello===true && msg.v===1 && !windowsHost && location.protocol==="https:" &&');
    edit('      if(windowsTrust.size) {','      if(currentTrust().size) {');
    edit('          if(windowsHost===started && !windowsPractice)\n            display(publicCodes.has(error?.message)?error.message:"LICENSE_IO","无法恢复授权，工作区保持锁定。");',
        '          if(windowsHost===started && !windowsPractice) {\n            const code=error?.message;\n            if(code==="IDENTITY_MISSING") display(code,"本机测试身份已失效。请导出新的测试申请并获取对应许可。");\n            else display(publicCodes.has(code)?code:"LICENSE_IO","无法恢复授权，工作区保持锁定。");\n          }');
    edit('"tiku-commercial-c4b-v1"','"tiku-v1-internal-learning-v1"');
    edit('  const routes = new Map([\n    ["activate"', '  const routes = new Map([\n    ["activation-request", () => createInternalRequest()],\n    ["activate"');
    edit('此候选尚未配置商业验签信任及授权激活。','此内部版本只接受这个工作区的测试许可。');
    edit(`      const workspace="WindowsWorkspace";
      const authority={};
      windowsAuthority=authority;
      verifiedWorkspaceAuthorities.set(authority,{domain:"commercial",workspace,owner:"windows",
        generation:1,epoch:0,permissions:["read","write"]});
      const api=bindWorkspaceAuthority(authority,workspace);
      await api.connect();
      check();
      // C4-B-PROVISIONING-ANCHOR
      const handle=startPracticeSession(authority,workspace,"windows-session");`, `      const authority={};
      windowsAuthority=authority;
      await connectInternalWorkspace(authority,check);
      check();
      const handle=startPracticeSession(authority,internalWorkspace,internalSession);`);

    edit("    async function resolve(commandId, digest, afterMaintenance = false) {","    async function resolve(commandId, digest, afterMaintenance = false, abandonPreviewIntent = false) {");
    edit("      // Absence and unchanged base permit only retry of this exact command.","      if (abandonPreviewIntent && intent.commandId.startsWith(\"D-\") && !intent.learning &&\n          !Object.hasOwn(intent,\"replayObjects\")) {\n        // A preview build could leave an intent without the data needed to retry.\n        // The read above proved the active root, unchanged base, and absent receipt.\n        await finishIntent(observation);\n        return result(\"NOT_COMMITTED\",\"PREVIEW_WRITE_ABANDONED\");\n      }\n      // Absence and unchanged base permit only retry of this exact command.");
    edit("        if (learningBinding) planned.learning = learningBinding;","        if (learningBinding) planned.learning = learningBinding;\n        else if (commandId.startsWith(\"D-\")) planned.replayObjects = objects;");
    edit('    async function checkedLearning(snapshot) {','    async function checkedLearning(snapshot, captureReceipts = false) {');
    edit('      const doc = unpackLearning(snapshot);\n      try {','      const doc = unpackLearning(snapshot);\n      const archive = new Map(internalArchive(snapshot).map(r => [r.commandId,r]));\n      try {');
    edit("      const archive = new Map(internalArchive(snapshot).map(r => [r.commandId,r]));\n      try {\n        for (const q of doc.catalog.questions) {","      const archive = new Map(internalArchive(snapshot).map(r => [r.commandId,r]));\n      const rootCacheKey = snapshot.control.root.id + \"|\" + snapshot.control.root.seal.hash;\n      if (!verifiedSnapshotRoots.has(rootCacheKey)) {\n      try {\n        learningCheck(internalCatalogIsValid(doc.catalog));\n        learningCheck(internalPicturesMatch(doc.catalog,readInternalMedia(snapshot)));\n        const represented = new Set(internalAllQuestions(doc.catalog).map(questionKey));\n        learningCheck(doc.ledger.events.every(event => represented.has(questionKey(event))));\n        learningCheck(new Set(doc.favorites).size === doc.favorites.length && doc.favorites.every(key => represented.has(key)));\n        for (const q of doc.catalog.questions) {");
    edit("      } catch {\n        storageError(\"LEARNING_INTEGRITY\");\n      }\n      const receipts=await transaction(\"readonly\",async io=>{","      } catch {\n        storageError(\"LEARNING_INTEGRITY\");\n      }\n      if (verifiedSnapshotRoots.size >= 32) verifiedSnapshotRoots.clear();\n      verifiedSnapshotRoots.add(rootCacheKey);\n      }\n      const receipts=await transaction(\"readonly\",async io=>{");
    edit(`        for (const c of doc.ledger.commits) {
          const r = await io.get("receipts",c.commandId);
          learningCheck(r?.outcome==="success" && r.learning?.requestHash===c.requestHash &&
            r.learning.sequence===c.sequence && r.commandId===c.commandId && r.revision<=current.revision &&
            r.epoch<=current.epoch && validReference(r.root) &&
            (r.revision!==current.revision || (r.epoch===current.epoch && equalStorage(r.root,current.root))) &&
            c.sequence>last && c.sequence<=high,"LEARNING_INTEGRITY");
          verifiedReceipts.push(r);
          last=c.sequence;
        }`, `        const fetched = await Promise.all(doc.ledger.commits.map(c => {
          const historical = archive.get(c.commandId);
          return historical ? Promise.resolve({historical:true,r:historical}) : io.get("receipts",c.commandId).then(r => ({historical:false,r}));
        }));
        for (let i = 0; i < doc.ledger.commits.length; i++) {
          const c = doc.ledger.commits[i], {historical,r} = fetched[i];
          learningCheck(r?.outcome==="success" && r.learning?.requestHash===c.requestHash &&
            r.learning.sequence===c.sequence && r.commandId===c.commandId && validReference(r.root) &&
            c.sequence>last && c.sequence<=high,"LEARNING_INTEGRITY");
          if (!historical) learningCheck(r.revision<=current.revision && r.epoch<=current.epoch &&
            (r.revision!==current.revision || (r.epoch===current.epoch && equalStorage(r.root,current.root))),"LEARNING_INTEGRITY");
          verifiedReceipts.push(r);
          last=c.sequence;
        }`);
    edit('      return doc;\n    }\n\n    async function quarantineLearning', '      return captureReceipts ? {learning:doc,receipts,media:readInternalMedia(snapshot)} : doc;\n    }\n\n    async function quarantineLearning');
    edit('      const reference = saved.j.binding[choice];','      const reference = saved.j.binding[choice];\n      const restoredHistory = outcome === "success" ? internalArchive({data:saved.candidate}) : [];\n      const restoredSequence = restoredHistory.at(-1)?.learning.sequence ?? 0;');
    edit('        await io.put("control", "current", next);\n        await io.add("receipts", r.commandId, r);','        if (restoredSequence) {\n          if (!Number.isSafeInteger(restoredSequence) || restoredSequence > maxInternalBackupSequence) storageError("LEARNING_INTEGRITY");\n          const sequence = (await io.get("journal","$learning-sequence")) ?? 0;\n          const nextSequence = Math.max(sequence,restoredSequence);\n          if (nextSequence >= Number.MAX_SAFE_INTEGER - 1000000) storageError("LEARNING_INTEGRITY");\n          await io.put("journal","$learning-sequence",nextSequence);\n        }\n        await io.put("control", "current", next);\n        await io.add("receipts", r.commandId, r);');
    edit('            const doc=await checkedLearning(snapshot);\n            const learning=known?.learning',`            const {learning:doc,receipts,media}=await checkedLearning(snapshot,true);
            const archived = internalArchive(snapshot);
            if (archived.some(row => row.commandId === cmd.commandId)) storageError("COMMAND_CONFLICT");
            if (cmd.type === "undo" && archived.some(row => row.commandId === doc.ledger.events.find(e => e.eventId === cmd.target)?.commandId))
              storageError("UNDO_TARGET");
            const learning=known?.learning`);
    edit("            const digest=await describe(rootId,objects,learning);","            const builtBundle=await bundle(rootId,objects);\n            const target=ref(builtBundle);\n            const digest=await writeDigest(target,learning);\n            const receipt={ commandId:cmd.commandId, digest, outcome:\"success\", root:target,\n              revision:safeNext(control.revision), epoch:control.epoch, learning };\n            internalBackupData({...doc,...changed},[...receipts,receipt],media);");
    edit("            const answer=await submit({commandId:cmd.commandId,digest,expected:control,rootId,objects},learning);","            const answer=await submit({commandId:cmd.commandId,digest,expected:control,rootId,objects},learning,builtBundle);");
    edit("\"EXAM_ALREADY_SUBMITTED\",\"PAPER_CHANGED\",\"LEARNING_NOT_INITIALIZED\"].includes(error.message)","\"EXAM_ALREADY_SUBMITTED\",\"PAPER_CHANGED\",\"LEARNING_NOT_INITIALIZED\",\"INTERNAL_SAMPLE_LIMIT\"].includes(error.message)");
    edit("      if (answer.code === \"DEFINITE_ABORT\") failureMessage = \"存储未能保存本次操作。\";","      if (answer.code === \"DEFINITE_ABORT\") failureMessage = \"存储未能保存本次操作。\";\n      if (answer.code === \"INTERNAL_SAMPLE_LIMIT\") failureMessage = \"已到内部版的可备份容量上限，本次未写入。\";");
    edit('return {state:"READY",control,questions:catalog.questions,undoTarget,byDay:projection.byDay,history:ledger.events,stats:projection.stats,',
        'return {state:"READY",control,questions:catalog.questions,undoTarget,byDay:projection.byDay,history:ledger.events,stats:projection.stats,\n            favorites:shown.learning.favorites,cards:projection.cards,');
    edit("            favorites:shown.learning.favorites,cards:projection.cards,","            favorites:shown.learning.favorites.filter(key => projection.cards.some(card=>card.key===key)),cards:projection.cards,\n            media:shown.media,sources:internalActiveSources(catalog),allSources:internalSources(catalog),retiredCount:catalog.retiredQuestions?.length ?? 0,");
    edit('          const undoTarget = latest && latest.epoch === control.epoch &&','          const undoTarget = latest && latest.epoch === control.epoch &&\n            !shown.restoredIds.includes(latest.commandId) &&');
    edit('return result("READY","LEARNING_VIEW",{revision:snapshot.control.revision,learning});',
         'return result("READY","LEARNING_VIEW",{revision:snapshot.control.revision,learning:{...learning,projection:normalizeProjectionCompat(learning.projection)},media:readInternalMedia(snapshot),restoredIds:internalArchive(snapshot).map(row=>row.commandId)});');
    edit('      return Object.freeze({view,pending,current,confirmed,',`      return Object.freeze({view,pending,current,confirmed,
        previewBank:previewInternalBank,importBank:importInternalBank,renameSource:renameInternalSource,reorderSource:reorderInternalSource,previewRemoveSource:previewRemoveInternalSourceApi,removeSource:removeInternalSource,toggleFavorite:toggleInternalFavorite,prepareRestore:prepareInternalRestore,applyRestore:applyInternalRestore,
        async backup() { const {learning,receipts,media} = await internalData(); return media.length ? {learning,receipts,media} : {learning,receipts}; },`);
    edit('    return Object.freeze({ connect, read: readBusiness, status: workspaceStatus, describe, submit, query, maintenance, learning, practice });',
         input("internal-storage.js"));
    edit('    function active() { return !lifecycle.signal.aborted; }',`    function active() { return !lifecycle.signal.aborted; }

    const dataTools = mountInternalData(panel,port,lifecycle,{
      current:() => current,
      render:() => renderState(state),
      async run(operation) {
        if (!active() || busy || refreshing || pending) return;
        await perform(async () => {
          try { await operation(); }
          catch (error) { dataTools.announce("DATA_ERROR",error.message === "OUTCOME_UNKNOWN" ? "保存结果待核对。请关闭并重新打开程序。" : error.message === "INTERNAL_SAMPLE_LIMIT" ? "已到内部版的可备份容量上限，本次未写入。" : "操作未确认：" + error.message); }
          return active() ? refreshRoot() : "LOCKED";
        });
      }
    });`);
    edit('      stats.replaceChildren();\n      choices.replaceChildren();','      stats.replaceChildren();\n      dataTools.reset();\n      choices.replaceChildren();');
    edit('      if (next === "LOCKED" || next === "RECOVERY_REQUIRED") clearPractice();','      if (next === "LOCKED" || next === "RECOVERY_REQUIRED") clearPractice();\n      else dataTools.state(shown,current,editable);');
    edit('  // C1_TEST_INSERTION_ANCHOR',input("internal.js") + "\n" + input("internal-catalog.js"));
    const practice = require("./practice-presentation.cjs").updatePresentation(html);
    const exam = require("./internal-exam.cjs").activateExam(practice);
    const report = require("./internal-report.cjs").activateReport(exam);
    const shell = require("./original-shell.cjs").restoreOriginalShell(report);
    const routine = require("./original-routine.cjs").activateRoutine(shell);
    const snapshot = require("./internal-snapshot.cjs").activateSnapshots(routine);
    const imports = require("./internal-import-review.cjs").activateImportReview(snapshot);
    return require("./internal-activation.cjs").presentInternalActivation(imports);
}

if (require.main === module) {
    const publicKey = JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
    if (publicKey.kty !== "EC" || publicKey.crv !== "P-256" || !publicKey.x || !publicKey.y || Object.hasOwn(publicKey,"d"))
        throw Error("Expected a P-256 public key only.");
    const html = buildCore(publicKey);
    const digest = crypto.createHash("sha256").update(html).digest("hex");
    fs.writeFileSync(path.join(root,"source","Host","Core.TEST-ONLY.html"),html);
    fs.writeFileSync(path.join(root,"source","Host","core.sha256"),digest);
    console.log(digest);
}

module.exports = {buildCore};
