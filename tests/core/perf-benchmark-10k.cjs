"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const winDir = path.resolve(__dirname, "..");
const artifact = path.resolve(process.argv[2] || path.join(winDir, "out", "r22-final", "host", "Core.TEST-ONLY.html"));
const fixturePath = path.resolve(process.argv[3] || path.join(winDir, "evidence", "flow-O59p78", "returned-large.json"));
const outJsonPath = path.resolve(process.argv[4] || path.join(winDir, "evidence", "r22-perf-benchmark-10k.json"));
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

async function wait(fn, reason, maxTries = 600) {
  for (let i = 0; i < maxTries; i++) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  throw Error(reason);
}

(async () => {
  assert.ok(fs.existsSync(artifact), "Missing artifact: " + artifact);
  assert.ok(fs.existsSync(fixturePath), "Missing fixture: " + fixturePath);
  const fixtureBytes = fs.statSync(fixturePath).size;

  const dir = fs.mkdtempSync(path.join(winDir, "evidence", "perf10k-"));
  const userData = path.join(dir, "browser");
  const file = path.join(dir, "bench-core.html");
  const injection = `
addEventListener("load", async () => {
  try {
    let authority, api;
    const start = async () => {
      authority = {};
      api = await connectInternalWorkspace(authority, () => {});
      windowsPractice = startPracticeSession(authority, internalWorkspace, internalSession);
    };
    windowsLicenseState = async () => btoa("synthetic-test-license");
    activateWindowsBytes = async () => { await start(); return { ok: true }; };
    await start();
    window.benchApi = {
      async packFull() {
        const b = await api.practice(internalSession).backup();
        const packed = await packInternalBackup(b.learning, b.receipts, b.media ?? []);
        return { jsonBytes: JSON.stringify(packed).length, questions: b.learning.catalog.questions.length, events: b.learning.ledger.events.length, exams: b.learning.ledger.exams.length };
      }
    };
  } catch (error) {
    document.body.dataset.testError = error.message;
  }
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

  try {
    const portFile = path.join(userData, "DevToolsActivePort");
    const port = await wait(() => {
      try { return fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0]; }
      catch (e) { if (!["ENOENT", "EBUSY"].includes(e.code)) throw e; }
    }, "Edge failed to start", 200);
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
        const msg = JSON.parse(data);
        if (!pending.has(msg.id)) return;
        const cb = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) cb.reject(Error(msg.error.message));
        else cb.resolve(msg.result);
      });
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
      const read = async expr => {
        const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      };
      const click = selector => read("document.querySelector(" + JSON.stringify(selector) + ").click()");
      const setVal = (selector, val) => read(
        "((x,v)=>{x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));})"
        + "(document.querySelector(" + JSON.stringify(selector) + ")," + JSON.stringify(val) + ")"
      );
      const fileInput = async (selector, filename) => {
        const { root } = await send("DOM.getDocument");
        const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
        assert.ok(nodeId, "Missing input selector: " + selector);
        await send("DOM.setFileInputFiles", { nodeId, files: [filename] });
      };
      const getHeapMb = async () => {
        const m = await send("Performance.getMetrics");
        const entry = m.metrics.find(x => x.name === "JSHeapUsedSize");
        return entry ? Math.round((entry.value / (1024 * 1024)) * 100) / 100 : null;
      };
      const round = n => Math.round(n * 10) / 10;

      await send("Performance.enable");
      await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: pathToFileURL(file).href });
      await wait(() => read("document.querySelector('[data-practice-status]')?.dataset.state === 'READY' || document.body?.dataset.testError"), "Empty init timeout");
      assert.equal(await read("document.body.dataset.testError"), undefined);
      const emptyHeapMb = await getHeapMb();

      // (a) Restore preview + confirm apply (11.3 MB / 10,000 questions)
      await click("#practice-empty button");
      const tRestorePreviewStart = performance.now();
      await fileInput("#internal-restore", fixturePath);
      await wait(() => read("document.querySelector('#internal-status')?.dataset.code === 'RESTORE_PREVIEW' && !document.querySelector('#internal-restore-confirm')?.disabled"), "Restore preview timeout", 1200);
      const restorePreviewMs = round(performance.now() - tRestorePreviewStart);

      const tRestoreApplyStart = performance.now();
      await click("#internal-restore-confirm");
      await wait(() => read("document.querySelector('#internal-status')?.dataset.code === 'RESTORED' && document.querySelector('#practice-picker')?.options.length === 10000"), "Restore apply timeout", 2400);
      const restoreApplyMs = round(performance.now() - tRestoreApplyStart);
      const postRestoreHeapMb = await getHeapMb();

      // (b) Cold reload with 10,000 questions already in IndexedDB
      const tColdReloadStart = performance.now();
      await send("Page.reload");
      await wait(() => read("document.querySelector('[data-practice-status]')?.dataset.state === 'READY' && document.querySelector('#practice-picker')?.options.length === 10000"), "Cold reload 10k timeout", 2400);
      const coldReloadReadyMs = round(performance.now() - tColdReloadStart);
      const coldReloadHeapMb = await getHeapMb();

      // (c) Global search hitting 10000th question
      await click("#original-bottom [data-open-search]");
      await wait(() => read("document.querySelector('#original-search')?.open"), "Search dialog open timeout");
      const tSearchStart = performance.now();
      await read("((x)=>{x.value='合成容量题 10000';x.dispatchEvent(new Event('input',{bubbles:true}));})(document.querySelector('#original-search-input'))");
      await wait(() => read("document.querySelectorAll('#original-search-results button').length >= 1 && document.querySelector('#original-search-count')?.textContent?.includes('1')"), "Search result #10000 timeout");
      const globalSearchHit10000Ms = round(performance.now() - tSearchStart);
      const searchMatchesText = await read("document.querySelector('#original-search-count')?.textContent");
      await click("#original-search [data-action='close-dialog'], #original-search button[value='cancel'], #original-search .dialog-close").catch(() => read("document.querySelector('#original-search')?.close()"));
      await read("if (document.querySelector('#original-search')?.open) document.querySelector('#original-search').close()");

      // (d) Source filter switch across 5 sources (10,000 -> ~2,000 questions) then back to all
      const filterSources = await read("[...document.querySelector('#practice-source-filter').options].map(o => ({ value: o.value, text: o.textContent }))");
      const targetSource = filterSources.find(o => o.value && o.value !== "");
      assert.ok(targetSource, "Missing source filter option");
      const tFilterStart = performance.now();
      await setVal("#practice-source-filter", targetSource.value);
      await wait(() => read("document.querySelector('#practice-picker')?.options.length > 0 && document.querySelector('#practice-picker')?.options.length < 10000"), "Source filter switch timeout");
      const sourceFilterSwitchMs = round(performance.now() - tFilterStart);
      const filteredQuestionCount = await read("document.querySelector('#practice-picker').options.length");

      await setVal("#practice-source-filter", "");
      await wait(() => read("document.querySelector('#practice-picker')?.options.length === 10000"), "Restore all sources timeout");

      // (e) 5 consecutive answer saves (stepping from tail unanswered single/judgment questions)
      const tailValues = await read("(() => { const p = document.querySelector('#practice-picker'); const vals = []; for (let i = p.options.length - 1; i >= Math.max(0, p.options.length - 30); i--) vals.push(p.options[i].value); return vals; })()");
      const answerSaveMs = [];
      for (const qVal of tailValues) {
        if (answerSaveMs.length >= 5) break;
        await setVal("#practice-picker", qVal);
        const ready = await read("(() => { const sub = document.querySelector('[data-practice=submit]'); const inp = document.querySelector('fieldset input[type=radio]'); return !!sub && !sub.disabled && !!inp; })()");
        if (!ready) continue;
        await click("fieldset input[type=radio]");
        const tAnsStart = performance.now();
        await click("[data-practice=submit]");
        await wait(() => read("document.querySelector('[data-practice-status]')?.dataset.state === 'SAVED'"), "Answer save timeout");
        answerSaveMs.push(round(performance.now() - tAnsStart));
      }
      assert.equal(answerSaveMs.length, 5, "Did not collect 5 consecutive single/judgment answer saves");

      // (f) 100-question exam generate, answer ALL 100 questions across 5 pages, then submit
      await click("#internal-open-exam");
      await wait(() => read("document.querySelector('#dlgExam')?.open"), "Open exam dialog timeout");
      await setVal("#examCount", "100");
      const tExamGenStart = performance.now();
      await click("#dlgExam [data-action='exam-start']");
      await wait(() => read("!document.querySelector('#examPane')?.hidden && document.querySelectorAll('#examRoot .exam-card').length > 0"), "Exam start timeout", 1200);
      const examGenerate100Ms = round(performance.now() - tExamGenStart);

      let answeredInExam = 0;
      for (let page = 0; page < 5; page++) {
        const startIdx = page * 20;
        const endIdx = startIdx + 20;
        answeredInExam += await read(`(() => {
          let n = 0;
          for (let i = ${startIdx}; i < ${endIdx}; i++) {
            const btn = document.querySelector('#examCard' + i + ' button[data-action="exam-pick"]');
            if (btn && !btn.disabled) { btn.click(); n++; }
          }
          return n;
        })()`);
        if (page < 4) {
          const moved = await read(`(() => {
            const nextBtn = [...document.querySelectorAll('#examRoot button[data-action="exam-page"]')].find(b => b.textContent.trim() === '下一页' && !b.disabled);
            if (nextBtn) { nextBtn.click(); return true; }
            return false;
          })()`);
          assert.equal(moved, true, "Failed to advance exam page " + (page + 1));
          await wait(() => read("!!document.querySelector('#examCard" + ((page + 1) * 20) + "')"), "Exam page " + (page + 1) + " render timeout");
        }
      }
      assert.equal(answeredInExam, 100, "Expected 100 answered questions in full-answer exam benchmark, got " + answeredInExam);

      await click("#examBar [data-action='exam-submit']");
      await wait(() => read("document.querySelector('#examConfirm')?.open"), "Exam confirm dialog timeout");
      const tExamSubmitStart = performance.now();
      await click("#exam-confirm-submit");
      await wait(() => read("!!document.querySelector('.exam-score')"), "Exam submit timeout", 2400);
      const examSubmit100Ms = round(performance.now() - tExamSubmitStart);
      const examScoreText = await read("document.querySelector('.exam-score')?.textContent");
      await click("#examBar [data-action='exam-exit']");
      await wait(() => read("document.querySelector('#examPane')?.hidden && !document.querySelector('#internal-open-report')?.disabled"), "Exam exit timeout", 1200);

      // (g) Report modal 4-chart render
      const tReportStart = performance.now();
      await click("#internal-open-report");
      await wait(() => read("document.querySelector('#dlgReport')?.open && Object.values(Chart.instances).length === 4"), "Report 4 charts timeout", 1200);
      const report4ChartsMs = round(performance.now() - tReportStart);
      const chartCount = await read("Object.values(Chart.instances).length");
      await read("if (document.querySelector('#dlgReport')?.open) document.querySelector('#dlgReport').close()");

      // (h) Full backup pack (~11.3 MB)
      const tPackStart = performance.now();
      const packedMeta = await read("benchApi.packFull()");
      const backupPackMs = round(performance.now() - tPackStart);

      // (i) Post-benchmark JS heap
      const postBenchHeapMb = await getHeapMb();
      const answerAvgMs = round(answerSaveMs.reduce((a, b) => a + b, 0) / answerSaveMs.length);
      const answerMaxMs = Math.max(...answerSaveMs);

      const report = {
        result: "PASS",
        measuredAt: new Date().toISOString(),
        environment: {
          platform: process.platform,
          arch: process.arch,
          artifact,
          fixture: fixturePath,
          fixtureBytes
        },
        dataset: {
          questions: packedMeta.questions,
          sources: filterSources.filter(o => o.value && o.value !== "all").length,
          filteredSourceSampleCount: filteredQuestionCount,
          answerSampleCount: answerSaveMs.length,
          examAnsweredQuestions: answeredInExam,
          eventsAfterBench: packedMeta.events,
          examsAfterBench: packedMeta.exams,
          exportedJsonBytes: packedMeta.jsonBytes,
          searchMatchesText,
          examScoreText,
          chartsRendered: chartCount
        },
        timingsMs: {
          restorePreviewMs,
          restoreApplyMs,
          restoreTotalMs: round(restorePreviewMs + restoreApplyMs),
          coldReloadReadyMs,
          globalSearchHit10000Ms,
          sourceFilterSwitchMs,
          answerSaveMs,
          answerSaveAvgMs: answerAvgMs,
          answerSaveMaxMs: answerMaxMs,
          examGenerate100Ms,
          examSubmit100Ms,
          report4ChartsMs,
          backupPackMs
        },
        heapMb: {
          emptyInit: emptyHeapMb,
          afterRestore: postRestoreHeapMb,
          afterColdReload: coldReloadHeapMb,
          afterAllBenchmarks: postBenchHeapMb,
          peakObserved: Math.max(emptyHeapMb, postRestoreHeapMb, coldReloadHeapMb, postBenchHeapMb)
        }
      };

      fs.writeFileSync(outJsonPath, JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
    } finally {
      ws.close();
    }
  } finally {
    browser.kill();
  }
})().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
