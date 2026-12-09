"use strict";
const fs=require("node:fs");
const path=require("node:path");
const asset=name=>fs.readFileSync(path.join(__dirname,name),"utf8").trimEnd();

function activateExam(html) {
    const template=html.slice(html.indexOf('<template id="c1-inactive-workspace">'));
    if(!template.startsWith("<template"))throw Error("Original workspace template missing");
    const edit=(before,after)=>{
        if(html.split(before).length!==2)throw Error("Exam integration anchor: "+before.slice(0,100));
        html=html.replace(before,()=>after);
    };
    function portion(start,end) {
        const from=template.indexOf(start);
        const to=template.indexOf(end,from+start.length);
        if(from<0||to<0)throw Error("Original exam resource missing: "+start);
        return template.slice(from,to+end.length);
    }
    const bar=portion('<header class="exam-bar" id="examBar" hidden>','</header>').replace(' id="examBar" hidden',' id="examBar"');
    const dialog=portion('<dialog class="dlg dlg-sm" id="dlgExam"','</dialog>')
        .replace('<div class="dlg-actions">','<p id="exam-setup-status" role="status"></p>\n<div id="exam-history" hidden aria-label="历史考试成绩"></div>\n<div class="dlg-actions">');
    const exam=asset("internal-exam.html").replace("<!-- ORIGINAL_EXAM_BAR -->",()=>bar).replace("<!-- ORIGINAL_EXAM_DIALOG -->",()=>dialog);
    const shuffle=portion("\nfunction shuffleInPlace(","\n}");
    const choose=portion("\nfunction buildExamPaper(","\n}");
    const css=asset("internal-exam.css");
    const endCss=html.indexOf('</style>');
    if(endCss<0) throw Error('Missing active style');
    html=html.slice(0,endCss)+'\n'+css+'\n'+html.slice(endCss);
    edit('    <button class="study-quiet" type="button" data-open-study="internal-bank-tools">数据管理</button>',
        '    <div class="study-toolbar"><button class="study-quiet" id="internal-open-exam" type="button" disabled>模拟考试</button>\n<button class="study-quiet" type="button" data-open-study="internal-bank-tools">数据管理</button></div>');
    edit('</main>\n<script id="c1-active">',exam+'\n</main>\n<script id="c1-active">');
    edit('  let mountedPractice;',shuffle+'\n'+choose+'\n'+asset("internal-exam.js")+'\n\n  let mountedPractice;');
    edit('    const dataTools = mountInternalData(panel,port,lifecycle,{',
        '    const examTools = mountInternalExam(panel,port,lifecycle,() => { void refreshWorkspace(); });\n    const dataTools = mountInternalData(panel,port,lifecycle,{');
    edit('      presentation.render(shown,current,editable,visibleQuestions);',
        '      presentation.render(shown,current,editable,visibleQuestions);\n      examTools.update(shown,editable);');
    edit('...(["practice","undo"].includes(cmd.type) ? {practiceCommand:cmd} : {})',
        '...(cmd.type === "exam" ? {examCommand:cmd} : {practiceCommand:cmd})');
    edit('sources:internalActiveSources(catalog),allSources:internalSources(catalog),retiredCount:catalog.retiredQuestions?.length ?? 0,',
        'sources:internalActiveSources(catalog),allSources:internalSources(catalog),retiredCount:catalog.retiredQuestions?.length ?? 0,exams:ledger.exams,');
    edit('        save: (command,control,now) => ["practice","undo"].includes(command.type)',
        '        saveExam:(command,control,now) => command.type === "exam" ? core.save(command,control,now) : result("FAILED","INVALID_LEARNING_INPUT"),\n        findExam:command => command.type === "exam" ? core.find(command) : result("FAILED","INVALID_LEARNING_INPUT"),\n        save: (command,control,now) => ["practice","undo"].includes(command.type)');
    edit("return {...answer, projection:current.learning.projection, projectionRevision:current.revision};",
        "return {...answer, projection:current.learning.projection, projectionRevision:current.revision,exams:current.learning.ledger.exams};");
    edit('learningCheck(Array.isArray(command.paper) && command.paper.length > 0);',
        'learningCheck(Array.isArray(command.paper) && command.paper.length > 0 && command.paper.length <= 100);');
    return html;
}
module.exports={activateExam};
