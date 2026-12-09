"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function activateImportReview(html) {
    const edit=(from,to)=>{
        if(html.split(from).length!==2) throw Error("Import review anchor: "+from.slice(0,100));
        html=html.replace(from,()=>to);
    };
    edit('<small>题库 JSON</small>','<small>JSON / CSV / DOCX / XLSX / PDF</small>');
    edit('id="internal-import" type="file" accept=".json,application/json"','id="internal-import" type="file" multiple accept=".json,.csv,.docx,.xlsx,.pdf,application/json,text/csv,application/pdf"');
    edit('            <details id="internal-snapshots">',asset("internal-paste.html")+"\n"+asset("internal-import-review.html")+'\n            <details id="internal-snapshots">');
    edit('              <button class="study-primary" id="internal-import-confirm" type="button" hidden>确认导入</button>',
      '              <button class="study-primary" id="internal-import-confirm" type="button" hidden>确认导入</button>\n              <button class="study-quiet" id="internal-import-cancel" type="button" hidden>取消整批</button>');
    edit('  function mountInternalData(panel, port, lifecycle, controls) {',
      asset("internal-office-zip.js")+"\n\n"+asset("internal-office-import.js")+"\n\n"+asset("internal-word-rich.js")+"\n\n"+asset("internal-picture.js")+"\n\n"+asset("internal-import-parser.js")+"\n\n"+asset("internal-text-import.js")+"\n\n"+asset("internal-pdf-import.js")+'\n\n'+asset("internal-import-ui.js")+'\n\n  function mountInternalData(panel, port, lifecycle, controls) {');
    edit('    return Object.hasOwn(learning,"settings") ? 4 : learning.ledger.exams.length ? 3 : (learning.catalog.version ?? 1);',
      '    if (internalAllQuestions(learning.catalog).some(q=>q.picture?.paragraph)) return 7;\n    if (internalAllQuestions(learning.catalog).some(q=>q.picture)) return 6;\n    if (internalAllQuestions(learning.catalog).some(q=>q.origin || q.explanation)) return 5;\n    return Object.hasOwn(learning,"settings") ? 4 : learning.ledger.exams.length ? 3 : (learning.catalog.version ?? 1);');
    edit('<h2 data-practice-question></h2>','<h2 data-practice-question></h2>\n            <img id="practice-picture" class="internal-question-picture" alt="" hidden>\n            <details id="practice-question-origin" hidden><summary>查看来源原文</summary><pre></pre></details>');
    edit('      prompt.textContent = current ? current.prompt : "";',
      '      prompt.textContent = current ? current.prompt : "";\n      const trace = panel.querySelector("#practice-question-origin");\n      paintInternalPicture(panel.querySelector("#practice-picture"),current?.picture && shown?.media?.find(asset=>asset.id===current.picture.id),"题干图片");\n      trace.hidden = !current?.origin;\n      trace.open = false;\n      trace.querySelector("pre").textContent = current?.origin ? current.origin.location+"\\n"+current.origin.text : "";');
    edit('      shell.showGrade(event,current);','      if (event.type === "answer" && current?.explanation && questionKey(current) === questionKey(event)) feedback.textContent += " 解析："+current.explanation;\n      shell.showGrade(event,current);');
    edit('      prompt.textContent = "";\n      clearFeedback();','      prompt.textContent = "";\n      const trace = panel.querySelector("#practice-question-origin");\n      paintInternalPicture(panel.querySelector("#practice-picture"),null,"");\n      trace.hidden = true;trace.open = false;trace.querySelector("pre").textContent = "";\n      clearFeedback();');
    const style=html.indexOf("</style>");
    if(style<0)throw Error("Import review stylesheet anchor missing");
    html=html.slice(0,style)+asset("internal-import.css")+"\n"+html.slice(style);

    edit("img-src data: blob:; base-uri", "img-src data: blob:; worker-src blob:; base-uri");
    const pdf=asset("vendor-pdfjs/pdf.min.mjs"), moduleWorker=asset("vendor-pdfjs/pdf.worker.min.mjs");
    const workerExport="export{WorkerMessageHandler};";
    if (!moduleWorker.endsWith(workerExport) || moduleWorker.split("import.meta.url").length!==3)
      throw Error("Unexpected locked PDF.js worker shape");
    const worker=moduleWorker.slice(0,-workerExport.length).replaceAll("import.meta.url","self.location.href");
    new (require("node:vm").Script)(worker);
    if ([pdf,worker].some(code=>/<\/script/i.test(code))) throw Error("Unexpected inline PDF.js delimiter");
    const end=html.lastIndexOf("</body>");
    if (end<0) throw Error("Missing PDF.js document boundary");
    const license=asset("vendor-pdfjs/LICENSE");
    if (license.includes("-->")) throw Error("Unexpected PDF.js license delimiter");
    const scripts="<!-- PDF.js 5.6.205\n"+license+"\n-->\n"+
      '<script id="internal-pdf-worker" type="application/x-tiku-module">\n'+worker+"\n</script>\n"+
      '<script type="module">\n'+pdf+"\nglobalThis.tikuPdfInternal=globalThis.pdfjsLib;\n</script>\n";
    return html.slice(0,end)+scripts+html.slice(end);
}
module.exports={activateImportReview};

