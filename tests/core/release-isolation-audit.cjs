"use strict";
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");

const winDir = path.resolve(__dirname, "..");
const andDir = path.resolve(winDir, "..", "android-step2");
const winZip = path.resolve(process.argv[2] || path.join(winDir, "deliverables", "Windows-内部测试版-r24.zip"));
const andApk = path.resolve(process.argv[3] || path.join(andDir, "deliverables", "Tiku-Android-Internal-r33.apk"));
const builtCorePath = path.resolve(process.argv[4] || path.join(winDir, "out", "r24-final", "host", "Core.TEST-ONLY.html"));
const outReportPath = path.resolve(process.argv[5] || path.join(winDir, "evidence", "r24-r33-release-isolation-audit.json"));
const privateHtmlPath = process.env.TIKU_PRIVATE_HTML || path.resolve(__dirname, "../../[题库]交互式刷题页面.html");

const pdfFixture = path.join(winDir, "evidence", "pdf-fixtures", "across-pages.pdf");
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

function samplePrivateSignatures(htmlPath) {
  const html = fs.readFileSync(htmlPath, "utf8");
  const marker = "const ALL_QUESTIONS = ";
  const start = html.indexOf(marker);
  assert.ok(start >= 0, "Private HTML missing ALL_QUESTIONS");
  const end = html.indexOf("];", start);
  assert.ok(end > start, "Private HTML ALL_QUESTIONS terminator missing");
  const questions = JSON.parse(html.slice(start + marker.length, end + 1));
  assert.ok(questions.length >= 5000, "Unexpected private question count");
  const promptSet = new Set();
  for (const item of questions) {
    const q = String(item?.question || "").trim();
    if (q.length >= 16) promptSet.add(q.slice(0, 32));
  }
  const prompts = [...promptSet];
  assert.ok(prompts.length >= 4000, "Insufficient full private prompt fingerprints: " + prompts.length);
  const markers = ["ALL_QUESTIONS", "体格检查", "实验室检查", "问诊诊断", "心电图", "DEFAULT_SOURCES = [", "DEFAULT_SOURCES=["];
  return { questionCount: questions.length, prompts, markers };
}

function runStaticPackageScan(sigs) {
  const py = `
import hashlib, json, re, sys, zipfile, io

payload = json.loads(sys.stdin.read())
win_zip = payload["winZip"]
and_apk = payload["andApk"]
built_core_path = payload["builtCorePath"]
prompts = payload["prompts"]
markers = payload["markers"]

expected_win_entries = {
    "CSV-导入样本.csv", "Excel-带题图样本.xlsx", "Excel-导入样本.xlsx",
    "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
    "TikuInternal.deps.json", "TikuInternal.dll", "TikuInternal.exe",
    "TikuInternal.runtimeconfig.json", "WebView2Loader.dll",
    "Word-带题图和公式样本.docx", "Word-导入样本.docx", "Word-段落题库样本.docx",
    "使用说明.md", "两道练习题.json", "主工作区-测试许可.json",
    "恢复工作区-测试许可.json", "文本粘贴样本.txt", "模拟考试样本.json", "综合练习样本.json"
}
expected_and_entries = {
    "AndroidManifest.xml", "resources.arsc", "classes.dex",
    "assets/core.html", "assets/core.sha256",
    "res/xml/data_extraction_rules.xml",
    "META-INF/TIKU-AND.SF", "META-INF/TIKU-AND.RSA", "META-INF/MANIFEST.MF"
}

forbidden_exts = (".p12", ".pfx", ".sqlite", ".db", ".pem", ".key", ".pdb", ".map")

prompt_bytes = [p.encode("utf-8") for p in prompts]
marker_bytes = [(m, m.encode("utf-8")) for m in markers]

def scan_bytes(label, data, results):
    for pb in prompt_bytes:
        if pb in data:
            results["privateQuestionHits"].append(label)
            break
    for m, mb in marker_bytes:
        if mb in data:
            results["privateMarkerHits"].append(f"{label}:{m}")
    text = data.decode("utf-8", errors="ignore")
    if re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----", text):
        results["sellerSecretHits"].append(f"{label}:PEM_PRIVATE_KEY")
    if re.search(r'"kty"\\s*:\\s*"EC"[^\\}]{0,220}"d"\\s*:', text) or re.search(r'"crv"\\s*:\\s*"P-256"[^\\}]{0,220}"d"\\s*:', text):
        results["sellerSecretHits"].append(f"{label}:JWK_PRIVATE_D")
    if re.search(r"\\bSIM-[A-Za-z0-9_-]{4,}\\b", text):
        results["sellerSecretHits"].append(f"{label}:SIM_ORDER")
    for qa in ("c4bFixture", "tiku-commercial-c4b-v1", '"purpose":"qa"', "ANDROID-TEST-ONLY"):
        if qa in text:
            results["qaHits"].append(f"{label}:{qa}")

def scan_archive(kind, archive_path, expected_entries):
    res = {
        "path": archive_path,
        "entryCount": 0,
        "unexpectedEntries": [],
        "missingEntries": [],
        "pathTraversalHits": [],
        "forbiddenExtensionHits": [],
        "privateQuestionHits": [],
        "privateMarkerHits": [],
        "sellerSecretHits": [],
        "qaHits": [],
        "nestedOfficeScans": 0,
        "coreHtmlChecks": None
    }
    core_html = None
    with zipfile.ZipFile(archive_path) as zf:
        names = zf.namelist()
        res["entryCount"] = len(names)
        for n in names:
            if ".." in n.split("/") or ".." in n.split("\\\\") or n.startswith("/") or n.startswith("\\\\") or ":" in n:
                res["pathTraversalHits"].append(n)
            if n.lower().endswith(forbidden_exts):
                res["forbiddenExtensionHits"].append(n)
        name_set = set(names)
        res["unexpectedEntries"] = sorted(name_set - expected_entries)
        res["missingEntries"] = sorted(expected_entries - name_set)
        for n in names:
            raw = zf.read(n)
            scan_bytes(f"{kind}:{n}", raw, res)
            if n.lower().endswith((".xlsx", ".docx")):
                res["nestedOfficeScans"] += 1
                with zipfile.ZipFile(io.BytesIO(raw)) as oz:
                    for oname in oz.namelist():
                        oraw = oz.read(oname)
                        scan_bytes(f"{kind}:{n}!{oname}", oraw, res)
                        if re.search(r'TargetMode="External"', oraw.decode("utf-8", errors="ignore")):
                            res["qaHits"].append(f"{kind}:{n}!{oname}:ExternalTarget")
            if kind == "windows" and n == "TikuInternal.dll":
                built_core = open(built_core_path, "rb").read()
                pos = raw.find(built_core)
                assert pos > 0, "TikuInternal.dll does not contain exact Core.TEST-ONLY.html bytes"
                core_html = raw[pos:pos + len(built_core)]
            if kind == "android" and n == "assets/core.html":
                core_html = raw
    assert core_html is not None, f"Missing core.html in {kind}"
    html_text = core_html.decode("utf-8")
    ext_scripts = re.findall(r"<script\\b[^>]*\\bsrc\\s*=", html_text, flags=re.I)
    ext_links = re.findall(r"<link\\b[^>]*\\bhref\\s*=", html_text, flags=re.I)
    csp_ok = bool(re.search(r"<meta\\s+http-equiv=.Content-Security-Policy.[^>]*default-src\\s+.none.", html_text, flags=re.I))

    bundle_checks = [
        (r'<script id="c1-inactive-chart">[\\s\\S]*?</script>', "Chart.js v4.4.4"),
        (r'<!--[\\s\\S]*?Apache License[\\s\\S]*?-->', "Apache License"),
        (r'<script id="internal-pdf-worker" type="application/x-tiku-module">[\\s\\S]*?</script>', "pdfjsVersion"),
        (r'<script type="module">\\s*/\\*\\*\\s*\\*\\s*@licstart[\\s\\S]*?Copyright 2024 Mozilla Foundation[\\s\\S]*?globalThis\\.pdfjsLib=[\\s\\S]*?</script>', "pdfjsVersion")
    ]
    custom_html = html_text
    bundled_text = []
    for pat, marker_str in bundle_checks:
        m = re.search(pat, custom_html)
        assert m is not None, f"Missing verified bundled library block ({marker_str}) in {kind}"
        assert marker_str in m.group(0), f"Unexpected library header for {marker_str} in {kind}"
        bundled_text.append(m.group(0))
        custom_html = custom_html[:m.start()] + custom_html[m.end():]

    url_re = r"https?://[^\\s\\x22\\x27<>\\x60\\\\)]+"
    custom_urls = sorted(set(re.findall(url_re, custom_html)))
    custom_unexpected = [u for u in custom_urls if not u.startswith("https://tiku-v1-internal.invalid") and not any(
        ok in u for ok in ("www.w3.org/", "schemas.openxmlformats.org/")
    )]
    bundled_urls = sorted(set(re.findall(url_re, "\\n".join(bundled_text))))
    bundled_allowed_fragments = (
        "www.w3.org/", "mozilla.github.io/", "github.com/chartjs/", "github.com/kurkle/",
        "www.chartjs.org", "www.jsdelivr.com/", "www.apache.org/", "opensource.org/",
        "http://ns.adobe.com/", "http://www.xfa.org/schema/",
        "http://\${e}", "http://\${t}", "http://example.com", "https://foo.bar"
    )
    bundled_unexpected = [u for u in bundled_urls if not any(ok in u for ok in bundled_allowed_fragments)]
    res["coreHtmlChecks"] = {
        "sha256": hashlib.sha256(core_html).hexdigest(),
        "bytes": len(core_html),
        "externalScriptTags": len(ext_scripts),
        "externalLinkTags": len(ext_links),
        "cspDefaultSrcNone": csp_ok,
        "customCodeExternalUrls": [u for u in custom_urls if not u.startswith("https://tiku-v1-internal.invalid") and "www.w3.org/" not in u and "schemas.openxmlformats.org/" not in u],
        "bundledLibraryUrlCount": len(bundled_urls),
        "bundledLibraryUrls": bundled_urls,
        "unexpectedHttpUrls": custom_unexpected + bundled_unexpected
    }
    return res

out = {
    "windows": scan_archive("windows", win_zip, expected_win_entries),
    "android": scan_archive("android", and_apk, expected_and_entries)
}
print(json.dumps(out, ensure_ascii=False))
`;
  const stdout = execFileSync("python", ["-c", py], {
    input: JSON.stringify({ winZip, andApk, builtCorePath, prompts: sigs.prompts, markers: sigs.markers }),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true
  });
  return JSON.parse(stdout);
}

async function wait(fn, reason) {
  for (let i = 0; i < 200; i++) {
    const value = await fn();
    if (value) return value;
    await delay(80);
  }
  throw Error(reason);
}

async function runDynamicOfflineCheck() {
  const dir = fs.mkdtempSync(path.join(winDir, "evidence", "audit-ui-"));
  const userData = path.join(dir, "browser");
  const file = path.join(dir, "offline-audit.html");
  const pictureFixture = path.join(dir, "Excel-带题图样本.xlsx");
  execFileSync("python", ["-c",
    "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); open(sys.argv[2],'wb').write(z.read('Excel-带题图样本.xlsx'))",
    winZip, pictureFixture], { windowsHide: true });
  const injection = `
addEventListener("load", async () => {
  try {
    const authority = {};
    const api = await connectInternalWorkspace(authority, () => {});
    const handle = startPracticeSession(authority, internalWorkspace, internalSession);
    windowsPractice = handle;
    window.auditApi = {
      backup: () => api.practice(internalSession).backup(),
      exportPack: async () => {
        const b = await api.practice(internalSession).backup();
        return packInternalBackup(b.learning, b.receipts, b.media);
      }
    };
  } catch (error) { document.body.dataset.testError = error.message; }
}, { once: true });
`;
  const html = fs.readFileSync(builtCorePath, "utf8");
  const marker = "\n})();\n</script>";
  assert.equal(html.split(marker).length, 2);
  fs.writeFileSync(file, html.replace(marker, () => injection + marker));

  // Do not force proxy failure here; monitor all Network.requestWillBeSent events so any live network attempt is caught.
  const browser = spawn(edge, [
    "--headless=new", "--no-first-run", "--disable-gpu", "--disable-component-update",
    "--disable-background-networking", "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0", "--user-data-dir=" + userData, "about:blank"
  ], { windowsHide: true, stdio: "ignore" });

  try {
    const portFile = path.join(userData, "DevToolsActivePort");
    const port = await wait(() => {
      try { return fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0]; }
      catch (e) { if (!["ENOENT", "EBUSY"].includes(e.code)) throw e; }
    }, "Edge failed to start");
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    const ws = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
    try {
      await new Promise((ok, fail) => {
        ws.addEventListener("open", ok, { once: true });
        ws.addEventListener("error", fail, { once: true });
      });
      const pending = new Map();
      const httpRequests = [];
      const blobUrls = [];
      const consoleErrors = [];
      let id = 0;
      ws.addEventListener("message", ({ data }) => {
        const msg = JSON.parse(data);
        if (msg.method === "Network.requestWillBeSent") {
          const u = msg.params.request.url;
          if (/^https?:/i.test(u)) httpRequests.push(u);
          else if (/^blob:/i.test(u)) blobUrls.push(u);
        }
        if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
          consoleErrors.push(msg.params.entry.text);
        }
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
      const expect = expr => wait(() => read(expr), expr);
      const click = selector => read("document.querySelector(" + JSON.stringify(selector) + ").click()");
      const set = (selector, val) => read(
        "((x,v)=>{x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));})"
        + "(document.querySelector(" + JSON.stringify(selector) + ")," + JSON.stringify(val) + ")"
      );
      const fileInput = async (selector, filename) => {
        const { root } = await send("DOM.getDocument");
        const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
        assert.ok(nodeId);
        await send("DOM.setFileInputFiles", { nodeId, files: [filename] });
      };

      await send("Log.enable");
      await send("Network.enable");
      await send("Page.navigate", { url: pathToFileURL(file).href });
      await expect("document.querySelector('[data-practice-status]')?.dataset.state === 'READY' || document.body?.dataset.testError");
      assert.equal(await read("document.body.dataset.testError"), undefined);

      // 1. 导入带图 Excel（验证图片）
      await click("#practice-empty button");
      await fileInput("#internal-import", pictureFixture);
      await expect("document.querySelectorAll('#internal-import-review-list button').length > 0");
      const picCount = await read("document.querySelectorAll('#internal-import-review-list button').length");
      for (let i = 0; i < picCount; i++) {
        await read("document.querySelectorAll('#internal-import-review-list button')[" + i + "].click()");
        if (await read("(() => { const b = document.querySelector('#internal-import-confirm-picture'); return !!b && !b.hidden && !b.disabled; })()")) {
          await click("#internal-import-confirm-picture");
        }
      }
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
      await click("#internal-import-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");

      // 2. 导入文本型 PDF（触发内嵌 PDF.js Blob Worker）
      await fileInput("#internal-import", pdfFixture);
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORT_PREVIEW' && !document.querySelector('#internal-import-confirm').disabled");
      await click("#internal-import-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'IMPORTED' && !document.querySelector('#internal-import').disabled");

      // 3. 答题并打开学习报告渲染 4 张 Chart.js 图表
      await click("fieldset input");
      await click("[data-practice=submit]");
      await expect("document.querySelector('[data-practice-status]').dataset.state === 'SAVED'");
      await click("#internal-open-report");
      await expect("document.querySelector('#dlgReport').open");
      const chartCount = await read("Object.values(Chart.instances).length");
      assert.equal(chartCount, 4);
      await click("#dlgReport [data-action='close-dialog']");

      // 4. 题源排序与移除
      const sources = await read("auditApi.backup().then(b => [...new Set(b.learning.catalog.questions.map(q => q.sourceId))])");
      assert.equal(sources.length, 2);
      await set("#internal-source-edit", sources[0]);
      await click("#internal-source-move-down");
      await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REORDERED' && !document.querySelector('#internal-import').disabled");
      await set("#internal-source-edit", sources[0]);
      await click("#internal-source-remove");
      await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVE_PREVIEW' && !document.querySelector('#internal-source-remove-confirm').disabled");
      await click("#internal-source-remove-confirm");
      await expect("document.querySelector('#internal-status').dataset.code === 'SOURCE_REMOVED' && !document.querySelector('#internal-import').disabled");

      // 5. 导出打包校验（浏览器内存打包调用，免宿主文件对话框）
      const backupLen = await read("auditApi.exportPack().then(p => JSON.stringify(p).length)");
      assert.ok(backupLen > 1000);

      assert.deepEqual(httpRequests, [], "Observed unexpected HTTP/HTTPS network requests: " + JSON.stringify(httpRequests));
      assert.ok(blobUrls.length >= 1, "Expected embedded PDF.js Blob Worker request");

      return {
        result: "PASS",
        evidence: dir,
        httpRequestsCount: httpRequests.length,
        httpRequests,
        blobWorkerRequestsCount: blobUrls.length,
        chartsRendered: chartCount,
        consoleErrors
      };
    } finally {
      ws.close();
    }
  } finally {
    browser.kill();
  }
}

(async () => {
  const sigs = samplePrivateSignatures(privateHtmlPath);
  const staticAudit = runStaticPackageScan(sigs);

  for (const side of [staticAudit.windows, staticAudit.android]) {
    assert.deepEqual(side.unexpectedEntries, [], "Unexpected entries: " + JSON.stringify(side.unexpectedEntries));
    assert.deepEqual(side.missingEntries, [], "Missing entries: " + JSON.stringify(side.missingEntries));
    assert.deepEqual(side.pathTraversalHits, [], "Path traversal hits");
    assert.deepEqual(side.forbiddenExtensionHits, [], "Forbidden extensions");
    assert.deepEqual(side.privateQuestionHits, [], "Private question hits");
    assert.deepEqual(side.privateMarkerHits, [], "Private marker hits");
    assert.deepEqual(side.sellerSecretHits, [], "Seller secret hits");
    assert.deepEqual(side.qaHits, [], "QA fixture hits");
    assert.equal(side.coreHtmlChecks.externalScriptTags, 0);
    assert.equal(side.coreHtmlChecks.externalLinkTags, 0);
    assert.equal(side.coreHtmlChecks.cspDefaultSrcNone, true);
    assert.deepEqual(side.coreHtmlChecks.unexpectedHttpUrls, [], "Unexpected HTTP URLs: " + JSON.stringify(side.coreHtmlChecks.unexpectedHttpUrls));
  }
  assert.equal(staticAudit.windows.coreHtmlChecks.sha256, staticAudit.android.coreHtmlChecks.sha256,
    "Windows and Android embedded core HTML must be byte-for-byte identical (wholeDocumentEqual)");
  assert.equal(staticAudit.windows.coreHtmlChecks.bytes, staticAudit.android.coreHtmlChecks.bytes);

  const dynamicAudit = await runDynamicOfflineCheck();
  const report = {
    result: "PASS",
    auditedAt: new Date().toISOString(),
    wholeDocumentEqual: true,
    privateSampling: {
      mode: "FULL_BANK_FINGERPRINT_SCAN",
      totalPrivateQuestions: sigs.questionCount,
      scannedPromptFingerprints: sigs.prompts.length,
      markerCount: sigs.markers.length
    },
    staticAudit,
    dynamicOfflineAudit: dynamicAudit
  };
  fs.writeFileSync(outReportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    result: "PASS",
    report: outReportPath,
    windowsEntries: staticAudit.windows.entryCount,
    androidEntries: staticAudit.android.entryCount,
    privateHits: 0,
    sellerSecretHits: 0,
    qaHits: 0,
    httpRequests: dynamicAudit.httpRequestsCount,
    blobWorkerRequests: dynamicAudit.blobWorkerRequestsCount,
    chartsRendered: dynamicAudit.chartsRendered
  }));
})().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
