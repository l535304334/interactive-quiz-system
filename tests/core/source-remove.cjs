"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const artifact = path.resolve(process.argv[2]);
const dir = fs.mkdtempSync(path.resolve(__dirname, "../evidence/ui-"));
const pictureFixture = path.resolve(__dirname, "../out/r20-rollback-final/Windows-内部测试版-r20/Excel-带题图样本.xlsx");
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const userData = path.join(dir, "browser");
const file = path.join(dir, "practice-preview.html");

const injection = `
addEventListener("load", async () => {
  try {
    let api, handle;
    async function start() {
      const authority = {};
      api = await connectInternalWorkspace(authority, () => {});
      handle = startPracticeSession(authority, internalWorkspace, internalSession);
      windowsPractice = handle;
    }
    const port = () => api.practice(internalSession);
    windowsLicenseState = async () => btoa("synthetic-test-license");
    activateWindowsBytes = async () => start();
    window.uiRemoveTest = {
      async backup() { return port().backup(); },
      async pack() {
        const data = await this.backup();
        return packInternalBackup(data.learning, data.receipts, data.media ?? []);
      },
      async validate(pack) {
        await validateInternalBackupPacket(pack);
        return true;
      },
      async snapshots() { return port().listSnapshots(); },
      failSnapshotOnce() {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function(value, key) {
          if (Array.isArray(key) && typeof key[1] === "string" && key[1].startsWith("$snapshot:")) {
            IDBObjectStore.prototype.add = add;
            throw new DOMException("Synthetic protection snapshot failure", "QuotaExceededError");
          }
          return add.call(this, value, key);
        };
      }
    };
    await start();
  } catch (error) { document.body.dataset.testError = error.message; }
}, { once: true });
`;

const html = fs.readFileSync(artifact, "utf8");
const marker = "\n})();\n</script>";
assert.equal(html.split(marker).length, 2);
fs.writeFileSync(file, html.replace(marker, () => injection + marker));

const browser = spawn(edge, [
  "--headless=new", "--no-first-run", "--disable-gpu", "--disable-component-update",
  "--disable-background-networking", "--proxy-server=http://127.0.0.1:1",
  "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
  "--user-data-dir=" + userData, "about:blank"
], { windowsHide: true, stdio: "ignore" });

async function wait(fn, reason) {
  for (let i = 0; i < 200; i++) {
    const value = await fn();
    if (value) return value;
    await delay(80);
  }
  throw Error(reason);
}

async function run() {
  const portFile = path.join(userData, "DevToolsActivePort");
  const port = await wait(() => fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0], "Edge failed to start");
  const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const ws = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
  try {
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const pending = new Map();
    let id = 0;
    ws.addEventListener("message", ({ data }) => {
      const result = JSON.parse(data);
      if (!pending.has(result.id)) return;
      const callback = pending.get(result.id);
      pending.delete(result.id);
      if (result.error) callback.reject(Error(result.error.message));
      else callback.resolve(result.result);
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const read = async expression => {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const expect = expression => wait(() => read(expression), expression);
    const click = selector => read("document.querySelector(" + JSON.stringify(selector) + ").click()");
    const set = (selector, value) => read(
      "((x,v)=>{x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));})"
      + "(document.querySelector(" + JSON.stringify(selector) + ")," + JSON.stringify(value) + ")"
    );
    const fileInput = async (selector, filename) => {
      const { root } = await send("DOM.getDocument");
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
      assert.ok(nodeId);
      await send("DOM.setFileInputFiles", { nodeId, files: [filename] });
    };
    const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });

    async function importPictureXlsx(targetValue = "") {
      await set("#internal-import-target", targetValue);
      await fileInput("#internal-import", pictureFixture);
      await expect("document.querySelectorAll('#internal-import-review-list button').length > 0");
      const count = await read("document.querySelectorAll('#internal-import-review-list button').length");
      for (let i = 0; i < count; i++) {
        await read("document.querySelectorAll('#internal-import-review-list button')[" + i + "].click()");
        const needsPictureConfirm = await read("(() => { const b = document.querySelector('#internal-import-confirm-picture'); return !!b && !b.hidden && !b.disabled; })()");
        if (needsPictureConfirm) {
          await click("#internal-import-confirm-picture");
        }
      }
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
      await click("#internal-import-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");
    }

    async function importJson(filename, payload, targetValue = "") {
      const full = path.join(dir, filename);
      fs.writeFileSync(full, JSON.stringify(payload));
      await set("#internal-import-target", targetValue);
      await fileInput("#internal-import", full);
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
      await click("#internal-import-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");
    }

    await size(1120, 790);
    await send("Page.navigate", { url: pathToFileURL(file).href });
    await expect("document.querySelector('[data-practice-status]')?.dataset.state === 'READY' || document.body?.dataset.testError");
    assert.equal(await read("document.body.dataset.testError"), undefined);

    // 1. 导入带题图的甲来源（样本含 2 题，其中 1 题带静态 PNG 题图）
    await click("#practice-empty button");
    await importPictureXlsx();
    const afterPic = await read("uiRemoveTest.backup()");
    assert.equal(afterPic.learning.catalog.questions.length, 2);
    assert.equal(afterPic.media.length, 1);
    const alphaSourceId = afterPic.learning.catalog.questions[0].sourceId;
    const alphaOriginalName = afterPic.learning.catalog.questions[0].source;
    const alphaQ1 = afterPic.learning.catalog.questions.find(q => !!q.picture);
    const alphaQ2 = afterPic.learning.catalog.questions.find(q => !q.picture);
    assert.ok(alphaQ1 && alphaQ2);

    // 2. 甲来源 #1（带图）答错并收藏，#2 答对
    async function pickByPrompt(promptText) {
      await read("(()=>{const s=document.querySelector('#practice-picker'); s.value=[...s.options].find(o=>o.textContent===" + JSON.stringify(promptText) + ").value; s.dispatchEvent(new Event('change'));})()");
    }
    const pickChoice = (q, wantCorrect) => {
      if (q.kind === "judgment") return String(wantCorrect ? q.answer : !q.answer);
      if (q.kind === "single") return wantCorrect ? q.answer : q.options.find(opt => opt !== q.answer);
      throw Error("Unexpected question kind in fixture: " + q.kind);
    };
    await pickByPrompt(alphaQ1.prompt);
    await click("fieldset input[value=" + JSON.stringify(pickChoice(alphaQ1, false)) + "]");
    await click("[data-practice=submit]");
    await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");
    await click("#internal-favorite");
    await expect("document.querySelector('#internal-favorite').getAttribute('aria-pressed') === 'true'");

    await pickByPrompt(alphaQ2.prompt);
    await click("fieldset input[value=" + JSON.stringify(pickChoice(alphaQ2, true)) + "]");
    await click("[data-practice=submit]");
    await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");

    // 3. 交一场仅含甲来源的模拟考试
    await click("#internal-open-exam");
    await expect("document.querySelector('#dlgExam').open");
    await set("#examSource", alphaSourceId);
    await click("#dlgExam [data-action=exam-start]");
    await expect("!document.querySelector('#examPane').hidden");
    const q2CardId = await read("[...document.querySelectorAll('.exam-card')].find(card=>card.textContent.includes(" + JSON.stringify(alphaQ2.prompt) + ")).id");
    await click("#" + q2CardId + " [data-value=" + JSON.stringify(pickChoice(alphaQ2, true)) + "]");
    await click("#examBar [data-action=exam-submit]");
    await click("#exam-confirm-submit");
    await expect("document.querySelector('.exam-score')?.textContent.includes('1 / 2')");
    await click("#examBar [data-action=exam-exit]");
    await expect("!document.querySelector('#internal-open-exam').disabled");

    // 4. 导入乙来源（含与甲来源 #1 同题号），并重导一次验证重复跳过
    await read("document.querySelector('#internal-bank-tools').open = true");
    const betaBank = {
      source: "乙来源",
      questions: [{ id: alphaQ1.questionId, prompt: "乙来源同号题：5 + 5 = ?", options: ["10", "11"], answer: "A" }]
    };
    await importJson("beta-1.json", betaBank);
    const betaDupPath = path.join(dir, "beta-dup.json");
    fs.writeFileSync(betaDupPath, JSON.stringify(betaBank));
    await set("#internal-import-target", "");
    await fileInput("#internal-import", betaDupPath);
    await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW'");
    assert.match(await read("document.querySelector('#internal-status').textContent"), /重复 1/);
    await click("#internal-import-confirm");
    await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED'");

    // 5. 甲来源改名 + 修订甲来源 #2
    await set("#internal-source-edit", alphaSourceId);
    await set("#internal-source-name", "甲来源 · 已改名");
    await click("#internal-source-rename");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_RENAMED'");

    await importJson("alpha-q2-rev.json", {
      source: alphaOriginalName,
      questions: [{ id: alphaQ2.questionId, prompt: "甲来源第二题（修订版）：4 + 4 = ?", options: ["8", "9"], answer: "A" }]
    }, alphaSourceId);

    // 5.5 题源排序：下移 -> 核对筛选器/身份/统计/冷重载 -> 上移恢复
    const beforeReorder = await read("uiRemoveTest.backup()");
    const betaSourceId = beforeReorder.learning.catalog.questions.find(q => q.source === "乙来源").sourceId;
    const identitySetBefore = beforeReorder.learning.catalog.questions.map(q => [q.sourceId, q.questionId, q.revisionId].join(":")).sort();
    assert.deepEqual(
      await read("[...document.querySelector('#practice-source-filter').options].slice(1).map(o=>o.value)"),
      [alphaSourceId, betaSourceId]
    );
    await set("#internal-source-edit", alphaSourceId);
    assert.equal(await read("document.querySelector('#internal-source-move-up').disabled"), true);
    assert.equal(await read("document.querySelector('#internal-source-move-down').disabled"), false);
    await click("#internal-source-move-down");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REORDERED' && !document.querySelector('#internal-import').disabled");
    assert.deepEqual(
      await read("[...document.querySelector('#practice-source-filter').options].slice(1).map(o=>o.value)"),
      [betaSourceId, alphaSourceId]
    );
    assert.equal(await read("document.querySelector('#internal-source-edit').value"), alphaSourceId);
    assert.equal(await read("document.querySelector('#internal-source-move-up').disabled"), false);
    assert.equal(await read("document.querySelector('#internal-source-move-down').disabled"), true);
    const afterReorder = await read("uiRemoveTest.backup()");
    assert.deepEqual(
      afterReorder.learning.catalog.questions.map(q => [q.sourceId, q.questionId, q.revisionId].join(":")).sort(),
      identitySetBefore
    );
    await send("Page.reload");
    await expect("document.querySelector('[data-practice-status]')?.dataset.state === 'READY'");
    assert.deepEqual(
      await read("[...document.querySelector('#practice-source-filter').options].slice(1).map(o=>o.value)"),
      [betaSourceId, alphaSourceId]
    );
    await read("document.querySelector('#internal-bank-tools').open = true");
    await set("#internal-source-edit", alphaSourceId);
    await click("#internal-source-move-up");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REORDERED' && !document.querySelector('#internal-import').disabled");
    assert.deepEqual(
      await read("[...document.querySelector('#practice-source-filter').options].slice(1).map(o=>o.value)"),
      [alphaSourceId, betaSourceId]
    );

    // 对甲来源修订版作答一次，使最近一步为甲来源题，稍后验证移除后不可 undo
    await pickByPrompt("甲来源第二题（修订版）：4 + 4 = ?");
    await click("fieldset input[value='A']");
    await click("[data-practice=submit]");
    await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");
    assert.equal(await read("document.querySelector('[data-practice=undo]').disabled"), false);

    const beforeRemove = await read("uiRemoveTest.backup()");
    const beforeCounts = {
      total: await read("document.querySelector('[data-metric=total]').textContent"),
      objective: await read("document.querySelector('[data-metric=objective]').textContent"),
      wrong: await read("document.querySelector('[data-metric=wrong]').textContent"),
      favorites: await read("document.querySelector('[data-metric=favorites]').textContent")
    };
    assert.equal(beforeCounts.total, "3");
    assert.equal(beforeCounts.wrong, "1");
    assert.equal(beforeCounts.favorites, "1");

    // 6. 预览移除 + 取消移除
    await read("document.querySelector('#internal-bank-tools').open = true");
    await set("#internal-source-edit", alphaSourceId);
    await click("#internal-source-remove");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_PREVIEW' && !document.querySelector('#internal-source-remove-box').hidden");
    const previewText = await read("document.querySelector('#internal-source-remove-summary').textContent");
    assert.match(previewText, /甲来源 · 已改名/);
    assert.match(previewText, /共 2 道题/);
    assert.match(previewText, /关联题图 1 张/);
    assert.match(previewText, /当前错题 1 道/);
    assert.match(previewText, /当前收藏 1 项/);
    assert.match(previewText, /关联历史考试 1 场/);

    // 移动端 390 / 320 宽度检查移除预览框不溢出
    for (const width of [390, 320]) {
      await size(width, 800, true);
      assert.equal(await read("document.documentElement.scrollWidth <= innerWidth"), true, "Horizontal overflow at " + width);
    }
    await size(1120, 790);

    await click("#internal-source-remove-cancel");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_CANCELLED' && document.querySelector('#internal-source-remove-box').hidden");
    assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "3");

    // 7. 保护快照写入失败时阻断移除，原数据 100% 保持
    // 先切一次收藏再切回以生成尚未创建自动快照的新 rootId，确保本次必触发写保护快照
    await pickByPrompt(alphaQ1.prompt);
    await click("#internal-favorite");
    await expect("document.querySelector('#internal-favorite').getAttribute('aria-pressed') === 'false'");
    await click("#internal-favorite");
    await expect("document.querySelector('#internal-favorite').getAttribute('aria-pressed') === 'true'");
    await set("#internal-source-edit", alphaSourceId);
    await click("#internal-source-remove");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_PREVIEW' && !document.querySelector('#internal-source-remove-confirm').disabled");
    await read("uiRemoveTest.failSnapshotOnce()");
    await click("#internal-source-remove-confirm");
    await expect("document.querySelector('#internal-status').dataset.code === 'DATA_ERROR' && !document.querySelector('#internal-import').disabled");
    assert.match(await read("document.querySelector('#internal-status').textContent"), /Synthetic protection snapshot failure|QuotaExceededError/);
    const afterProtFail = await read("uiRemoveTest.backup()");
    assert.equal(afterProtFail.learning.catalog.questions.length, beforeRemove.learning.catalog.questions.length);
    assert.equal(afterProtFail.learning.favorites.length, beforeRemove.learning.favorites.length);
    assert.equal(afterProtFail.receipts.length, beforeRemove.receipts.length);

    // 8. 并发过期预览拒绝：预览后在主界面对乙来源作答推进 revision，再点确认移除应被拒
    await set("#internal-source-edit", alphaSourceId);
    await click("#internal-source-remove");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_PREVIEW' && !document.querySelector('#internal-source-remove-confirm').disabled");
    await pickByPrompt("乙来源同号题：5 + 5 = ?");
    await click("fieldset input[value='A']");
    await click("[data-practice=submit]");
    await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");
    // 注意：state 刷新不会清掉同 sourceId 的预览，或如仍存在则点确认必须被 CAS 拦截
    const stillOpen = await read("!document.querySelector('#internal-source-remove-box').hidden");
    if (stillOpen) {
      await click("#internal-source-remove-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'DATA_ERROR'");
      assert.match(await read("document.querySelector('#internal-status').textContent"), /重新预览/);
      assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "3");
    }

    // 9. 再对甲来源修订题答一次（确保最近一步属于甲来源），然后正常安全移除甲来源
    await pickByPrompt("甲来源第二题（修订版）：4 + 4 = ?");
    if (!await read("document.querySelector('#original-redo').hidden")) await click("#original-redo");
    await click("fieldset input[value='A']");
    await click("[data-practice=submit]");
    await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");
    assert.equal(await read("document.querySelector('[data-practice=undo]').disabled"), false);

    await set("#internal-source-edit", alphaSourceId);
    await click("#internal-source-remove");
    await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_PREVIEW' && !document.querySelector('#internal-source-remove-confirm').disabled");
    await click("#internal-source-remove-confirm");
    await expect("['SOURCE_REMOVED','DATA_ERROR'].includes(document.querySelector('#internal-status').dataset.code) && !document.querySelector('#internal-import').disabled");
    const removeResultCode = await read("document.querySelector('#internal-status').dataset.code");
    const removeResultText = await read("document.querySelector('#internal-status').textContent");
    assert.equal(removeResultCode, "SOURCE_REMOVED", "Remove failed with: " + removeResultCode + " / " + removeResultText);

    // 断言移除后的当前集合、筛选器、统计、undo、历史考试与冷重载
    assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "1");
    assert.equal(await read("document.querySelector('[data-metric=objective]').textContent"), "1/1");
    assert.equal(await read("document.querySelector('[data-metric=wrong]').textContent"), "0");
    assert.equal(await read("document.querySelector('[data-metric=favorites]').textContent"), "0");
    assert.equal(await read("document.querySelector('[data-practice=undo]').disabled"), true);
    assert.equal(await read("[...document.querySelector('#practice-source-filter').options].some(o=>o.value===" + JSON.stringify(alphaSourceId) + ")"), false);
    assert.equal(await read("[...document.querySelector('#internal-source-edit').options].some(o=>o.value===" + JSON.stringify(alphaSourceId) + ")"), false);
    assert.match(await read("document.querySelector('#practice-history-total').textContent"), /5\/6/);

    // 历史考试仍可打开，显示已改名的题源名与原题图
    await click("#internal-open-exam");
    await expect("document.querySelector('#dlgExam').open");
    assert.equal(await read("[...document.querySelector('#examSource').options].some(o=>o.value===" + JSON.stringify(alphaSourceId) + ")"), false);
    await click("#exam-history button");
    await expect("!document.querySelector('#examPane').hidden");
    assert.equal(await read("[...document.querySelectorAll('.exam-card .tag-src')].every(el=>el.textContent==='甲来源 · 已改名')"), true);
    assert.equal(await read("(() => { const img = document.querySelector('#examRoot img.internal-question-picture'); return !!img && img.src.startsWith('data:image/png;base64,') && img.complete && img.naturalWidth > 0; })()"), true);
    await click("#examBar [data-action=exam-exit]");
    await expect("document.querySelector('#examPane').hidden");

    // 导出备份校验
    const backupPack = await read("uiRemoveTest.pack()");
    assert.equal(await read("uiRemoveTest.validate(" + JSON.stringify(backupPack) + ")"), true);

    // 冷重载验证持久化
    await send("Page.reload");
    await expect("document.querySelector('[data-practice-status]')?.dataset.state === 'READY'");
    assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "1");
    assert.equal(await read("document.querySelector('[data-metric=objective]').textContent"), "1/1");
    assert.match(await read("document.querySelector('#practice-history-total').textContent"), /5\/6/);

    // 10. 移除后重新导入原始甲来源文件：分配全新 sourceId，不冲突、不继承旧进度
    await read("document.querySelector('#internal-bank-tools').open = true");
    await importPictureXlsx("");
    const afterReimport = await read("uiRemoveTest.backup()");
    const reimported = afterReimport.learning.catalog.questions.find(q => q.prompt === alphaQ1.prompt);
    assert.ok(reimported, "Reimported question missing");
    assert.notEqual(reimported.sourceId, alphaSourceId, "Reimported source reused retired sourceId");
    assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "3");
    assert.equal(await read("document.querySelector('[data-metric=wrong]').textContent"), "0");
    assert.equal(await read("document.querySelector('[data-metric=favorites]').textContent"), "0");

    // 11. 通过自动快照列表找到移除前创建的 3 题保护快照，一键恢复复原
    await read("document.querySelector('#internal-snapshots').open = true");
    await expect("document.querySelectorAll('#internal-snapshot-list [data-snapshot-id]').length > 0");
    const protSnapId = await read("uiRemoveTest.snapshots().then(rows => rows.find(r => r.questions === 3 && r.wrong === 1 && r.favorites === 1 && r.exams === 1)?.id)");
    assert.ok(protSnapId, "Protection snapshot created before source removal was not found");
    await click("#internal-snapshot-list [data-snapshot-id=" + JSON.stringify(protSnapId) + "]");
    await expect("document.querySelector('#internal-snapshot-review').open");
    await click("#internal-snapshot-confirm");
    await expect("document.querySelector('#internal-status').dataset.code === 'RESTORED'");
    assert.equal(await read("document.querySelector('[data-metric=total]').textContent"), "3");
    assert.equal(await read("document.querySelector('[data-metric=wrong]').textContent"), "1");
    assert.equal(await read("document.querySelector('[data-metric=favorites]').textContent"), "1");
    assert.equal(await read("[...document.querySelector('#practice-source-filter').options].some(o=>o.value===" + JSON.stringify(alphaSourceId) + " && o.textContent==='甲来源 · 已改名')"), true);
    const restoredBackup = await read("uiRemoveTest.backup()");
    assert.equal(restoredBackup.media.length, 1);

    console.log(JSON.stringify({
      result: "PASS",
      evidence: dir,
      artifact,
      alphaSourceId,
      reimportedSourceId: reimported.sourceId,
      protectionSnapshotId: protSnapId,
      checks: [
        "source-reorder-persists-and-preserves-identity",
        "preview-impact", "mobile-width-390-320", "cancel-preserves",
        "protection-failure-blocks-removal", "stale-preview-rejected",
        "source-removed-and-history-preserved", "exam-history-picture-preserved",
        "undo-disabled-for-removed", "backup-valid", "reload-persists",
        "reimport-isolated-new-sourceId", "snapshot-restore-recovers-removed-source"
      ]
    }));
  } finally {
    ws.close();
  }
}

run().catch(error => {
  fs.writeFileSync(path.join(dir, "failure.json"), JSON.stringify({ error: error.stack }));
  console.error(error.stack);
  process.exitCode = 1;
}).finally(() => browser.kill());
