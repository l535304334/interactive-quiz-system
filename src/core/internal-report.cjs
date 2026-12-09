"use strict";
const fs = require("node:fs");
const path = require("node:path");
const asset = name => fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function activateReport(html) {
    const edit = (before,after) => {
        if (html.split(before).length !== 2) throw Error("Report integration anchor: "+before.slice(0,100));
        html = html.replace(before,()=>after);
    };
    const template = html.indexOf('<template id="c1-inactive-workspace">');
    const start = html.indexOf('<dialog class="dlg dlg-lg" id="dlgReport"',template);
    const end = html.indexOf("</dialog>",start) + "</dialog>".length;
    if (template < 0 || start < 0 || end < start) throw Error("Missing original report dialog");
    const dialog = html.slice(start,end)
        .replace('data-action="close-dialog"','type="button" data-action="close-dialog"')
        .replace('<svg class="ic"><use href="#i-x"/></svg>','×')
        .replace('class="visually-hidden"','class="study-sr-only"');
    const chartStart = '<script type="text/plain" id="c1-inactive-chart">';
    if (html.indexOf(chartStart) < end) throw Error("Missing locally bundled Chart.js");
    edit(chartStart,'<script id="c1-inactive-chart">');
    const cssEnd = html.indexOf("</style>");
    if (cssEnd < 0) throw Error("Missing active stylesheet");
    html = html.slice(0,cssEnd)+asset("internal-report.css")+"\n"+html.slice(cssEnd);
    edit('<div class="study-toolbar"><button class="study-quiet" id="internal-open-exam"',
        '<div class="study-toolbar"><button class="study-quiet" id="internal-open-report" type="button" disabled>学习报告</button>\n<button class="study-quiet" id="internal-open-exam"');
    edit('</main>\n<script id="c1-active">',dialog+'\n</main>\n<script id="c1-active">');
    edit('  let mountedPractice;',asset("internal-report.js")+'\n\n  let mountedPractice;');
    edit('    const examTools = mountInternalExam(panel,port,lifecycle,() => { void refreshWorkspace(); });',
        '    const examTools = mountInternalExam(panel,port,lifecycle,() => { void refreshWorkspace(); });\n    const reportTools = mountInternalReport(panel,lifecycle,key=>{\n      presentation.resetFilters();\n      onFiltersChanged();\n      const index = visibleQuestions.findIndex(q=>questionKey(q)===key);\n      if (index < 0) return;\n      picker.selectedIndex = index;\n      picker.dispatchEvent(new Event("change",{bubbles:true}));\n      prompt.tabIndex = -1;\n      prompt.focus();\n    });');
    edit('      examTools.update(shown,editable);','      examTools.update(shown,editable);\n      reportTools.update(shown,editable);');
    edit('byDay:projection.byDay,history:ledger.events,stats:projection.stats,\n            favorites:',
        'byDay:projection.byDay,timeZone:catalog.timeZone,history:ledger.events,stats:projection.stats,\n            favorites:');
    edit('  function projectLearning(catalog, ledger) {\n    const revoked = new Set(ledger.events.filter(e=>e.type==="undo").map(e=>e.target));\n    const active = ledger.events.filter(e=>e.type==="answer" && !revoked.has(e.eventId));',
        '  function activeLearningAnswers({events}) {\n    const revoked = new Set(events.filter(e=>e.type==="undo").map(e=>e.target));\n    return events.filter(e=>e.type==="answer" && !revoked.has(e.eventId));\n  }\n\n  function projectLearning(catalog, ledger) {\n    const active = activeLearningAnswers(ledger);');
    return html;
}
module.exports = {activateReport};

